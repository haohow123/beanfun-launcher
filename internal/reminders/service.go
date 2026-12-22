package reminders

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/haohow123/beanfun-launcher/internal/localpath"
)

const (
	snapshotName  = "snapshot.json"
	heartbeatName = "discord-reminders"

	ChangedEvent = "reminders:changed"
)

var (
	ErrNoFile = errors.New("reminders: no file chosen")
	ErrOff    = errors.New("reminders: turned off")
	errNoDir  = errors.New("reminders: no folder available")
)

type Prefs struct {
	Enabled      bool   `json:"enabled,omitempty"`
	MidnightDone string `json:"midnightDone,omitempty"`
	FileName     string `json:"fileName,omitempty"`
	ChosenOn     string `json:"chosenOn,omitempty"`
	Preset       bool   `json:"preset,omitempty"`
	CardHidden   bool   `json:"cardHidden,omitempty"`
	TasksVersion string `json:"tasksVersion,omitempty"`
	TasksChange  string `json:"tasksChange,omitempty"`
	TasksRemoved int    `json:"tasksRemoved,omitempty"`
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
	HasFile      bool `json:"hasFile"`
	Enabled      bool `json:"enabled"`
	TasksRemoved int  `json:"tasksRemoved"`

	FileName   string `json:"fileName"`
	ChosenOn   string `json:"chosenOn"`
	Preset     bool   `json:"preset"`
	CardHidden bool   `json:"cardHidden"`
}

type Overview struct {
	Tasks Tasks       `json:"tasks"`
	Check CheckResult `json:"check"`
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
	fileMu   sync.Mutex
	switchMu sync.Mutex

	mu       sync.Mutex
	prefs    Prefs
	stale    bool
	applied  int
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
		stale:  err != nil,

		onChanged: func() {},
	}
}

func (s *Service) resume() {
	if _, err := s.client.powershell(); err != nil {
		return
	}
	if !s.tasksRecorded() {
		s.startIfEnabled()
		return
	}
	s.spawn(func() {
		s.retireOwnTasks()
		s.startIfEnabled()
	})
}

func (s *Service) startIfEnabled() {
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	s.mu.Lock()
	wanted := s.prefs.Enabled && s.sending == nil
	s.mu.Unlock()
	if wanted {
		s.start()
	}
}

func (s *Service) lastSwitch() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.switches
}

func (s *Service) enabled() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.prefs.Enabled
}

func (s *Service) reload() {
	s.mu.Lock()
	if !s.stale {
		s.mu.Unlock()
		return
	}
	prefs, err := s.store.LoadReminders()
	if err == nil {
		s.prefs, s.stale = prefs, false
	}
	s.mu.Unlock()
	if err == nil {
		s.resume()
	}
}

func (s *Service) State() State {
	s.reload()
	s.mu.Lock()
	p := s.prefs
	s.mu.Unlock()
	return State{
		HasFile:      s.hasFile(),
		Enabled:      p.Enabled,
		TasksRemoved: p.TasksRemoved,
		FileName:     p.FileName,
		ChosenOn:     p.ChosenOn,
		Preset:       p.Preset,
		CardHidden:   p.CardHidden,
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

func (s *Service) Choose(path string) (CheckResult, error) {
	if err := localpath.Check(path); err != nil {
		return CheckResult{}, err
	}
	path = filepath.Clean(path)
	if err := localpath.RejectLink(path); err != nil {
		return CheckResult{}, err
	}
	if err := s.prepare(); err != nil {
		return CheckResult{}, err
	}
	s.reload()
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	return s.apply(context.Background(), path, false)
}

func (s *Service) apply(ctx context.Context, path string, preset bool) (CheckResult, error) {
	applied, err := s.client.WriteSnapshot(ctx, path, s.snapshot())
	if err != nil {
		return CheckResult{}, err
	}
	if !applied.OK {
		return CheckResult{Errors: applied.Errors}.withLists(), nil
	}
	s.mu.Lock()
	s.timesDay = ""
	s.applied++
	s.prefs.FileName = filepath.Base(path)
	s.prefs.Preset = preset
	s.prefs.ChosenOn = s.now().Format(dayFmt)
	if s.prefs.Enabled {
		s.prefs.MidnightDone = s.now().Format(dayFmt)
	}
	if err := s.store.SaveReminders(s.prefs); err != nil {
		slog.Warn("reminders: could not record the chosen file", "err", err)
	}
	s.mu.Unlock()
	check, err := s.client.Check(ctx, s.snapshot())
	if err != nil {
		slog.Warn("reminders: could not check the applied file", "err", err)
		return CheckResult{OK: true, Channel: applied.Channel}.withLists(), nil
	}
	return check, nil
}

func (s *Service) SetEnabled(on bool) error {
	s.mu.Lock()
	s.switches++
	request := s.switches
	s.mu.Unlock()
	s.reload()
	return s.switchTo(on, request)
}

func (s *Service) switchTo(on bool, request int) error {
	if on {
		if err := s.prepare(); err != nil {
			return err
		}
		if !s.hasFile() {
			return ErrNoFile
		}
	}
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	s.mu.Lock()
	if request != s.switches {
		s.mu.Unlock()
		return nil
	}
	next := s.prefs
	next.Enabled = on
	if on && !s.prefs.Enabled {
		next.MidnightDone = s.now().Format(dayFmt)
	}
	err := s.store.SaveReminders(next)
	if err == nil {
		s.prefs = next
	}
	s.mu.Unlock()
	if err != nil {
		return err
	}
	if on {
		s.start()
	} else {
		s.stop()
	}
	return nil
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
	ctx := context.Background()
	if !s.enabled() {
		check, err := s.client.Check(ctx, s.snapshot())
		if err != nil {
			return TestResult{}, err
		}
		if !check.OK || check.Channel != ChannelWindows {
			return TestResult{}, ErrOff
		}
	}
	return s.client.SendTest(ctx, s.snapshot())
}

func (s *Service) OpenEditor() error {
	return s.client.OpenEditor(context.Background())
}

func (s *Service) NoteDialogCancelled(detail string) {
	slog.Info("reminders: file dialog closed without a selection", "detail", detail)
}

func (s *Service) snapshot() string {
	return filepath.Join(s.client.dir, snapshotName)
}

func (s *Service) hasFile() bool {
	fi, err := os.Stat(s.snapshot())
	return err == nil && fi.Mode().IsRegular()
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
	s.removeDownloads()
	return nil
}

func (s *Service) start() {
	s.mu.Lock()
	s.last = s.now()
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
	if !s.prefs.Enabled || s.timesDay != now.Format(dayFmt) {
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
