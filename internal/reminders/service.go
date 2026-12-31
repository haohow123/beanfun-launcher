package reminders

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const (
	snapshotName  = "snapshot.json"
	stagedName    = "preset.json"
	heartbeatName = "discord-reminders"

	ChangedEvent = "reminders:changed"
)

var (
	ErrNoFile         = errors.New("reminders: no file chosen")
	ErrFileUnreadable = errors.New("reminders: could not read the chosen file")
	ErrOff            = errors.New("reminders: turned off")
	errNoDir          = errors.New("reminders: no folder available")
)

type Prefs struct {
	Enabled      bool     `json:"enabled,omitempty"`
	Channel      Channel  `json:"channel,omitempty"`
	MidnightDone string   `json:"midnightDone,omitempty"`
	FileName     string   `json:"fileName,omitempty"`
	ChosenOn     string   `json:"chosenOn,omitempty"`
	Preset       bool     `json:"preset,omitempty"`
	List         ListKind `json:"list,omitempty"`
	UpdatedAt    string   `json:"updatedAt,omitempty"`
	CardHidden   bool     `json:"cardHidden,omitempty"`
	DoneOn       string   `json:"doneOn,omitempty"`
	Done         []string `json:"done,omitempty"`
	TasksVersion string   `json:"tasksVersion,omitempty"`
	TasksChange  string   `json:"tasksChange,omitempty"`
	TasksRemoved int      `json:"tasksRemoved,omitempty"`
}

type PrefsStore interface {
	LoadReminders() (Prefs, error)
	SaveReminders(Prefs) error
}

type Scheduler interface {
	Heartbeat(name string, firstDelay time.Duration, fn func(context.Context) time.Duration)
	Stop(name string)
}

type State struct {
	HasFile      bool    `json:"hasFile"`
	Channel      Channel `json:"channel"`
	HasWebhook   bool    `json:"hasWebhook"`
	TasksRemoved int     `json:"tasksRemoved"`

	FileName   string `json:"fileName"`
	ChosenOn   string `json:"chosenOn"`
	CardHidden bool   `json:"cardHidden"`

	List        ListKind `json:"list"`
	HasCustom   bool     `json:"hasCustom"`
	UpdatedAt   string   `json:"updatedAt"`
	UpdateError string   `json:"updateError"`
	Refused     []string `json:"refused"`

	DoneOn string   `json:"doneOn"`
	Done   []string `json:"done"`
}

type Overview struct {
	Tasks Tasks       `json:"tasks"`
	Check CheckResult `json:"check"`
}

type Chosen struct {
	Check        CheckResult `json:"check"`
	WebhookTaken bool        `json:"webhookTaken"`
}

type Service struct {
	onChanged func()

	client *Client
	store  PrefsStore
	sched  Scheduler
	now    func() time.Time
	spawn  func(func())
	preset func(context.Context) ([]byte, error)

	retireMu sync.Mutex
	updateMu sync.Mutex
	fileMu   sync.Mutex
	switchMu sync.Mutex

	mu      sync.Mutex
	prefs   Prefs
	unread  error
	choices int
	refused []string

	triedAt   time.Time
	updateErr error
	endUpdate context.CancelFunc

	times    []string
	timesDay string
	last     time.Time
	sent     map[string]bool

	switches  int
	sending   context.Context
	stopSends context.CancelFunc
}

func NewService(dir string, store PrefsStore, sched Scheduler, onChanged func()) *Service {
	s := newService(NewClient(dir), store, sched)
	s.onChanged = onChanged
	s.watchDay()
	s.resume()
	return s
}

func newService(client *Client, store PrefsStore, sched Scheduler) *Service {
	prefs, err := store.LoadReminders()
	return &Service{
		client: client,
		store:  store,
		sched:  sched,
		now:    time.Now,
		spawn:  func(f func()) { go f() },
		preset: func(ctx context.Context) ([]byte, error) { return downloadPreset(ctx, PresetURL) },
		prefs:  prefs,
		unread: err,

		onChanged: func() {},
	}
}

func (s *Service) resume() {
	since := s.now()
	if _, err := s.client.powershell(); err != nil || s.isUnread() {
		return
	}
	err := s.adoptOldSettings()
	if err == nil {
		err = s.adoptOldList()
	}
	if err == nil {
		err = s.alignSnapshot()
	}
	if err != nil {
		slog.Warn("reminders: not sending, the settings do not match the list in use", "err", err)
		return
	}
	choice, usesDefault := s.lastChoice(), s.usesDefault()
	if !s.tasksRecorded() && !usesDefault {
		s.startIfWanted(since)
		return
	}
	s.spawn(func() {
		if usesDefault {
			_ = s.updateDefault(context.Background(), choice)
			s.keepDefaultUpdated()
		}
		s.retireOwnTasks()
		s.startIfWanted(since)
	})
}

func (s *Service) startIfWanted(since time.Time) {
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	to, err := s.destination()
	if err != nil {
		slog.Warn("reminders: not sending", "err", err)
		return
	}
	s.mu.Lock()
	idle := s.sending == nil
	s.mu.Unlock()
	if idle && to.sends() {
		s.start(since)
	}
}

func (s *Service) lastSwitch() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.switches
}

func (s *Service) isUnread() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.unread != nil
}

func (s *Service) reload() {
	s.mu.Lock()
	if s.unread == nil {
		s.mu.Unlock()
		return
	}
	prefs, err := s.store.LoadReminders()
	s.unread = err
	if err == nil {
		s.prefs = prefs
	}
	s.mu.Unlock()
	if err == nil {
		s.resume()
	}
}

func (s *Service) State() State {
	s.reload()
	p := s.savedPrefs()
	discord, _, _ := s.savedDiscord()
	s.mu.Lock()
	refused, updateError := s.refused, ""
	if p.List == ListDefault && s.updateErr != nil {
		updateError = s.updateErr.Error()
	}
	s.mu.Unlock()
	return State{
		HasFile:      s.hasFile(),
		Channel:      p.Channel,
		HasWebhook:   discord.Webhook != "",
		TasksRemoved: p.TasksRemoved,
		FileName:     p.FileName,
		ChosenOn:     p.ChosenOn,
		CardHidden:   p.CardHidden,
		List:         p.List,
		HasCustom:    isFile(s.listPath(ListCustom)),
		UpdatedAt:    p.UpdatedAt,
		UpdateError:  updateError,
		Refused:      refused,
		DoneOn:       p.DoneOn,
		Done:         append([]string{}, p.Done...),
	}
}

func (s *Service) SetCardHidden(hidden bool) error {
	s.reload()
	return s.update(func(p *Prefs) { p.CardHidden = hidden })
}

func (s *Service) Overview() (Overview, error) {
	if err := s.prepare(); err != nil {
		return Overview{}, err
	}
	o := Overview{Check: CheckResult{}.withLists()}
	ctx := context.Background()

	var status StatusResult
	var statusErr, checkErr error
	var wg sync.WaitGroup
	wg.Go(func() { status, statusErr = s.client.Status(ctx) })
	if s.hasFile() {
		wg.Go(func() { o.Check, checkErr = s.client.Check(ctx, s.snapshot()) })
	}
	wg.Wait()
	if err := errors.Join(statusErr, checkErr); err != nil {
		return Overview{}, err
	}
	o.Tasks = s.describe(status)
	return o, nil
}

func (s *Service) staged() string {
	return filepath.Join(s.client.dir, stagedName)
}

func (s *Service) stage(content []byte) error {
	return writeIfChanged(s.staged(), content)
}

func (s *Service) removeStaged() {
	err := asUserFn(func() error {
		var failures []error
		for _, pattern := range []string{stagedName, "*.json-*.tmp", snapshotName + ".tmp"} {
			paths, err := filepath.Glob(filepath.Join(s.client.dir, pattern))
			failures = append(failures, err)
			for _, path := range paths {
				failures = append(failures, os.Remove(path))
			}
		}
		return errors.Join(failures...)
	})
	if err != nil {
		slog.Warn("reminders: could not remove a list being applied", "err", err)
	}
}

func (s *Service) stop() {
	s.mu.Lock()
	if s.stopSends != nil {
		s.stopSends()
		s.sending, s.stopSends = nil, nil
	}
	s.mu.Unlock()
	s.sched.Stop(heartbeatName)
}

func (s *Service) SendTest() (TestResult, error) {
	if err := s.prepare(); err != nil {
		return TestResult{}, err
	}
	if !s.hasFile() {
		return TestResult{}, ErrNoFile
	}
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	ctx := s.untilStopped()
	to, err := s.destination()
	if err != nil {
		return TestResult{}, err
	}
	if to.channel == ChannelOff {
		return TestResult{}, ErrOff
	}
	if !to.sends() {
		return TestResult{}, ErrNoWebhook
	}
	if err := s.pointSnapshotAt(to); err != nil {
		return TestResult{}, err
	}
	result, err := s.client.SendTest(ctx, s.snapshot())
	if ctx.Err() != nil {
		return TestResult{}, ErrOff
	}
	return result, err
}

func (s *Service) untilStopped() context.Context {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sending == nil {
		return context.Background()
	}
	return s.sending
}

func (s *Service) OpenEditor() error {
	return s.client.OpenEditor(context.Background())
}

func (s *Service) OpenReleases() error {
	return s.client.OpenReleases(context.Background())
}

func (s *Service) NoteDialogCancelled(detail string) {
	slog.Info("reminders: file dialog closed without a selection", "detail", detail)
}

func (s *Service) snapshot() string {
	return filepath.Join(s.client.dir, snapshotName)
}

func (s *Service) hasFile() bool {
	return s.savedPrefs().List != ListNone && isFile(s.snapshot())
}

func (s *Service) prepare() error {
	if _, err := s.client.powershell(); err != nil {
		return err
	}
	if s.client.dir == "" {
		return errNoDir
	}
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if _, err := SyncScripts(s.client.dir); err != nil {
		return err
	}
	s.removeStaged()
	return nil
}

func (s *Service) start(since time.Time) {
	s.mu.Lock()
	s.last = since
	s.sent = map[string]bool{}
	s.timesDay = ""
	if s.sending == nil {
		s.sending, s.stopSends = context.WithCancel(context.Background())
	}
	s.mu.Unlock()
	s.sched.Heartbeat(heartbeatName, 0, func(ctx context.Context) time.Duration {
		s.tick(ctx)
		return untilNextMinute(s.now())
	})
}

func (s *Service) tick(ctx context.Context) {
	s.refreshTimes(ctx)
	if ctx.Err() != nil {
		return
	}
	due, sending := s.takeDue()
	for _, at := range due {
		s.spawn(func() { s.send(sending, at) })
	}
}

func (s *Service) refreshTimes(ctx context.Context) {
	today := s.now().Format(dayFmt)
	s.mu.Lock()
	fresh := s.timesDay == today
	s.mu.Unlock()
	if fresh {
		return
	}
	if err := s.prepare(); err != nil {
		slog.Warn("reminders: scripts unavailable", "err", err)
		return
	}
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if !s.hasFile() {
		s.setTimes(today, nil)
		s.skipMidnight()
		return
	}
	check, err := s.client.Check(ctx, s.snapshot())
	if err != nil {
		slog.Warn("reminders: could not read today's times", "err", err)
		return
	}
	if !check.OK {
		slog.Warn("reminders: the scripts refuse the current file", "errors", len(check.Errors))
	}
	times := check.Times
	if check.OK {
		times = append(times, midnight)
	}
	s.setTimes(today, times)
	s.onChanged()
}

func (s *Service) setTimes(day string, times []string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.timesDay, s.times = day, times
}

func (s *Service) takeDue() ([]time.Time, context.Context) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	if s.prefs.Channel == ChannelOff || s.timesDay != now.Format(dayFmt) {
		return nil, nil
	}
	var due []time.Time
	for _, at := range dueTimes(s.last, now, s.times, s.prefs.MidnightDone) {
		key := at.Format(dayFmt + " " + clockFmt)
		if !s.sent[key] {
			s.sent[key] = true
			due = append(due, at)
		}
		if at.Equal(startOfDay(now)) {
			s.markMidnightLocked(now)
		}
	}
	s.last = now
	return due, s.sending
}

func (s *Service) skipMidnight() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if now := s.now(); s.prefs.MidnightDone != now.Format(dayFmt) {
		s.markMidnightLocked(now)
	}
}

func (s *Service) markMidnightLocked(now time.Time) {
	s.prefs.MidnightDone = now.Format(dayFmt)
	if err := s.store.SaveReminders(s.prefs); err != nil {
		slog.Warn("reminders: could not record today's 00:00", "err", err)
	}
}

func (s *Service) send(ctx context.Context, at time.Time) {
	clock := at.Format(clockFmt)
	defer s.onChanged()
	status, err := s.client.Status(ctx)
	if ctx.Err() != nil {
		slog.Info("reminders: turned off before sending", "time", clock)
		return
	}
	if err != nil {
		slog.Warn("reminders: could not look for scheduled tasks, sending anyway", "time", clock, "err", err)
	}
	if status.Installed {
		slog.Info("reminders: scheduled tasks send this one", "time", clock)
		return
	}
	if err := s.client.Send(ctx, s.snapshot(), at); err != nil {
		slog.Warn("reminders: send failed", "time", clock, "err", err)
		return
	}
	slog.Info("reminders: sent", "time", clock)
}
