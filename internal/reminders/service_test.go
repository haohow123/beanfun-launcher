package reminders

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
	"github.com/haohow123/beanfun-launcher/internal/localpath"
)

type fakeStore struct {
	prefs   Prefs
	err     error
	loadErr error
}

func (f *fakeStore) LoadReminders() (Prefs, error) {
	if f.loadErr != nil {
		return Prefs{}, f.loadErr
	}
	return f.prefs, nil
}

func (f *fakeStore) SaveReminders(p Prefs) error {
	if f.err != nil {
		return f.err
	}
	f.prefs = p
	return nil
}

type fakeScheduler struct {
	beat    func(context.Context) time.Duration
	update  func(context.Context) time.Duration
	day     func(context.Context) time.Duration
	stopped int
	onStart func()
}

func (f *fakeScheduler) Heartbeat(name string, _ time.Duration, fn func(context.Context) time.Duration) {
	switch name {
	case updateHeartbeatName:
		f.update = fn
		return
	case dayHeartbeatName:
		f.day = fn
		return
	}
	f.beat = fn
	if f.onStart != nil {
		f.onStart()
	}
}

func (f *fakeScheduler) Stop(name string) {
	if name == dayHeartbeatName {
		f.day = nil
		return
	}
	f.beat = nil
	f.stopped++
}

type world struct {
	svc       *Service
	store     *fakeStore
	sched     *fakeScheduler
	now       time.Time
	mu        sync.Mutex
	times     string
	installed bool
	details   string
	tasks     []string
	onTasks   func() string
	checkErr  error
	statusErr bool
	refuse    bool
	sends     []string
	checks    int
	onStatus  func()
	onSend    func(context.Context)
}

func argAfter(args []string, name string) string {
	return args[slices.Index(args, name)+1]
}

func (w *world) run(ctx context.Context, _ string, args ...string) (deelevate.Result, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	reply := func(s string) (deelevate.Result, error) { return deelevate.Result{Stdout: []byte(s)}, nil }
	switch {
	case slices.Contains(args, "-Status"):
		if w.onStatus != nil {
			w.onStatus()
		}
		if w.statusErr {
			return deelevate.Result{}, errors.New("busy")
		}
		if w.details != "" {
			return reply(`{"ok":true,"installed":true,"tasks":2,"details":` + w.details + `}`)
		}
		if w.installed {
			return reply(`{"ok":true,"installed":true,"tasks":2}`)
		}
		return reply(`{"ok":true,"installed":false,"tasks":0}`)
	case slices.Contains(args, "-Time"):
		if w.onSend != nil {
			w.onSend(ctx)
		}
		w.sends = append(w.sends, argAfter(args, "-Date")+" "+argAfter(args, "-Time"))
		return reply("")
	case w.refuse:
		return deelevate.Result{Stdout: []byte(`{"ok":false,"errors":["設定檔有錯"]}`), ExitCode: 1}, nil
	case slices.Contains(args, "-DryRun"):
		w.checks++
		if w.checkErr != nil {
			return deelevate.Result{}, w.checkErr
		}
		return reply(`{"ok":true,"channel":"windows","times":` + w.times + `}`)
	}
	return w.changeTasks(args)
}

func newWorld(t *testing.T, start string, times string) *world {
	t.Helper()
	runAsSelf(t)
	origCheck := localpath.CheckFn
	localpath.CheckFn = func(string) error { return nil }
	t.Cleanup(func() { localpath.CheckFn = origCheck })
	w := &world{store: &fakeStore{}, sched: &fakeScheduler{}, now: clock(t, start), times: times}
	client := &Client{dir: t.TempDir(), run: w.run, powershell: func() (string, error) { return "powershell", nil }}
	w.svc = newService(client, w.store, w.sched)
	w.svc.now = func() time.Time { return w.now }
	w.svc.spawn = func(f func()) { f() }
	if err := os.WriteFile(w.svc.snapshot(), []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	return w
}

func clock(t *testing.T, s string) time.Time {
	t.Helper()
	at, err := time.ParseInLocation("2006-01-02 15:04:05", s, time.Local)
	if err != nil {
		t.Fatal(err)
	}
	return at
}

func (w *world) beatAt(t *testing.T, s string) {
	t.Helper()
	w.now = clock(t, s)
	if w.sched.beat == nil {
		t.Fatal("no heartbeat is running")
	}
	w.sched.beat(t.Context())
}

func (w *world) wantSends(t *testing.T, want ...string) {
	t.Helper()
	if !slices.Equal(w.sends, want) {
		t.Fatalf("sends = %q, want %q", w.sends, want)
	}
}

func TestDueTimes(t *testing.T) {
	times := []string{"00:00", "20:00", "20:01", "21:00"}
	tests := []struct {
		name, last, now, done string
		want                  []string
	}{
		{"nothing at this minute", "2026-12-22 19:58:00", "2026-12-22 19:59:00", "2026-12-22", nil},
		{"on time", "2026-12-22 19:59:00", "2026-12-22 20:00:00", "2026-12-22", []string{"2026-12-22 20:00"}},
		{"same minute again", "2026-12-22 20:00:00", "2026-12-22 20:00:40", "2026-12-22", nil},
		{"a slow tick catches up", "2026-12-22 19:59:30", "2026-12-22 20:01:10", "2026-12-22", []string{"2026-12-22 20:00", "2026-12-22 20:01"}},
		{"sleep drops what it missed", "2026-12-22 19:30:00", "2026-12-22 20:30:00", "2026-12-22", nil},
		{"waking on the minute still sends", "2026-12-22 19:30:00", "2026-12-22 21:00:05", "2026-12-22", []string{"2026-12-22 21:00"}},
		{"midnight on time", "2026-12-22 23:59:00", "2026-12-23 00:00:00", "2026-12-22", []string{"2026-12-23 00:00"}},
		{"midnight caught up later", "2026-12-23 09:00:00", "2026-12-23 09:01:00", "2026-12-21", []string{"2026-12-23 00:00"}},
		{"clock set back", "2026-12-22 20:30:00", "2026-12-22 19:59:00", "2026-12-22", nil},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var got []string
			for _, at := range dueTimes(clock(t, tc.last), clock(t, tc.now), times, tc.done) {
				got = append(got, at.Format("2006-01-02 15:04"))
			}
			if !slices.Equal(got, tc.want) {
				t.Fatalf("dueTimes = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestUntilNextMinute(t *testing.T) {
	got := untilNextMinute(clock(t, "2026-12-22 20:00:45"))
	if got < 15*time.Second || got > 16*time.Second {
		t.Fatalf("untilNextMinute = %v, want just over 15s", got)
	}
}

func TestService_SendsWhileEnabled(t *testing.T) {
	w := newWorld(t, "2026-12-22 19:58:30", `["00:00","20:00"]`)
	if err := w.svc.SetChannel(ChannelWindows); err != nil {
		t.Fatalf("SetChannel: %v", err)
	}
	w.beatAt(t, "2026-12-22 19:58:31")
	w.beatAt(t, "2026-12-22 19:59:00")
	w.wantSends(t)
	w.beatAt(t, "2026-12-22 20:00:00")
	w.beatAt(t, "2026-12-22 20:00:30")
	w.wantSends(t, "2026-12-22 20:00")
	w.beatAt(t, "2026-12-23 00:00:00")
	w.beatAt(t, "2026-12-23 00:01:00")
	w.wantSends(t, "2026-12-22 20:00", "2026-12-23 00:00")
	if !reflect.DeepEqual(w.store.prefs, Prefs{Channel: ChannelWindows, MidnightDone: "2026-12-23"}) {
		t.Fatalf("saved prefs = %+v", w.store.prefs)
	}
	if err := w.svc.SetChannel(ChannelOff); err != nil {
		t.Fatalf("SetChannel(ChannelOff): %v", err)
	}
	if w.sched.beat != nil || w.store.prefs.Channel != ChannelOff {
		t.Fatal("reminders still running after being turned off")
	}
}

func TestService_ResumeCatchesUpMidnightOnce(t *testing.T) {
	w := newWorld(t, "2026-12-22 09:00:00", `["00:00"]`)
	w.svc.prefs = Prefs{Channel: ChannelWindows, MidnightDone: "2026-12-21"}
	w.svc.resume()
	w.beatAt(t, "2026-12-22 09:00:01")
	w.wantSends(t, "2026-12-22 00:00")

	again := newService(w.svc.client, w.store, w.sched)
	again.now, again.spawn = w.svc.now, w.svc.spawn
	again.resume()
	w.beatAt(t, "2026-12-22 10:00:00")
	w.wantSends(t, "2026-12-22 00:00")
}

func TestService_ResumeStaysOff(t *testing.T) {
	w := newWorld(t, "2026-12-22 09:00:00", `["00:00"]`)
	w.svc.resume()
	if w.sched.beat != nil {
		t.Fatal("heartbeat started although reminders are off")
	}
}

func TestService_ChoosingAFileDoesNotSendItsMidnight(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
	w.svc.prefs = Prefs{Channel: ChannelWindows, MidnightDone: "2026-12-20"}
	w.svc.resume()
	w.times = `["00:00","12:05"]`
	got, err := w.svc.Choose(chosenFile(t))
	if err != nil || !got.Check.OK {
		t.Fatalf("Choose = %+v, %v", got, err)
	}
	w.beatAt(t, "2026-12-22 12:04:00")
	w.wantSends(t)
	w.beatAt(t, "2026-12-22 12:05:00")
	w.wantSends(t, "2026-12-22 12:05")
}

func TestService_ScheduledTasksSendInstead(t *testing.T) {
	w := newWorld(t, "2026-12-22 19:59:00", `["20:00"]`)
	w.installed = true
	if err := w.svc.SetChannel(ChannelWindows); err != nil {
		t.Fatal(err)
	}
	w.beatAt(t, "2026-12-22 20:00:00")
	w.wantSends(t)
	o, err := w.svc.Overview()
	if err != nil || o.Tasks.Owner != TasksOther || !reflect.DeepEqual(w.svc.State(), State{HasFile: true, Channel: ChannelWindows, Done: []string{}}) {
		t.Fatalf("Overview = %+v, %v", o, err)
	}
}

func TestService_SkippingASendTellsTheUI(t *testing.T) {
	w := newWorld(t, "2026-12-22 19:59:00", `["20:00"]`)
	if err := w.svc.SetChannel(ChannelWindows); err != nil {
		t.Fatal(err)
	}
	w.beatAt(t, "2026-12-22 19:59:01")
	changes := 0
	w.svc.onChanged = func() { changes++ }
	w.installed = true
	w.beatAt(t, "2026-12-22 20:00:00")
	w.wantSends(t)
	if changes != 1 {
		t.Fatalf("told the UI %d times, want 1", changes)
	}
}

func TestService_TurningOffStopsASendUnderWay(t *testing.T) {
	turnOff := func(t *testing.T, w *world) {
		t.Helper()
		if err := w.svc.SetChannel(ChannelOff); err != nil {
			t.Fatal(err)
		}
	}
	t.Run("before the script starts", func(t *testing.T) {
		w := newWorld(t, "2026-12-22 19:59:00", `["20:00"]`)
		if err := w.svc.SetChannel(ChannelWindows); err != nil {
			t.Fatal(err)
		}
		w.onStatus = func() { turnOff(t, w) }
		w.beatAt(t, "2026-12-22 20:00:00")
		w.wantSends(t)
	})
	t.Run("while the script runs", func(t *testing.T) {
		w := newWorld(t, "2026-12-22 19:59:00", `["20:00"]`)
		if err := w.svc.SetChannel(ChannelWindows); err != nil {
			t.Fatal(err)
		}
		var before, after error
		w.onSend = func(ctx context.Context) {
			before = ctx.Err()
			turnOff(t, w)
			after = ctx.Err()
		}
		w.beatAt(t, "2026-12-22 20:00:00")
		if before != nil || !errors.Is(after, context.Canceled) {
			t.Fatalf("send context: %v before and %v after turning off, want only the second cancelled", before, after)
		}
	})
	t.Run("and not the ones after turning on again", func(t *testing.T) {
		w := newWorld(t, "2026-12-22 19:59:00", `["20:00"]`)
		for _, to := range []Channel{ChannelWindows, ChannelOff, ChannelWindows} {
			if err := w.svc.SetChannel(to); err != nil {
				t.Fatal(err)
			}
		}
		w.beatAt(t, "2026-12-22 20:00:00")
		w.wantSends(t, "2026-12-22 20:00")
	})
}

func TestService_TheLastSwitchWins(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	var background sync.WaitGroup
	defer background.Wait()
	w.svc.spawn = func(f func()) { background.Go(f) }
	w.svc.fileMu.Lock()
	on := make(chan error, 1)
	go func() { on <- w.svc.SetChannel(ChannelWindows) }()
	for {
		w.svc.mu.Lock()
		arrived := w.svc.switches == 1
		w.svc.mu.Unlock()
		if arrived {
			break
		}
		time.Sleep(time.Millisecond)
	}
	if err := w.svc.SetChannel(ChannelOff); err != nil {
		t.Fatal(err)
	}
	w.svc.fileMu.Unlock()
	if err := <-on; err != nil {
		t.Fatal(err)
	}
	if w.svc.State().Channel != ChannelOff || w.store.prefs.Channel != ChannelOff || w.sched.beat != nil {
		t.Fatal("reminders are on although the last request was to turn them off")
	}
}

func TestService_AlwaysTriesMidnight(t *testing.T) {
	w := newWorld(t, "2026-12-22 23:58:00", `[]`)
	if err := w.svc.SetChannel(ChannelWindows); err != nil {
		t.Fatal(err)
	}
	w.beatAt(t, "2026-12-22 23:59:00")
	w.wantSends(t)
	w.beatAt(t, "2026-12-23 00:00:00")
	w.wantSends(t, "2026-12-23 00:00")
	w.refuse = true
	w.beatAt(t, "2026-12-24 00:00:00")
	w.wantSends(t, "2026-12-23 00:00")
}

func TestService_RetriesReadingTimes(t *testing.T) {
	w := newWorld(t, "2026-12-22 19:59:00", `["20:00"]`)
	w.checkErr = errors.New("busy")
	if err := w.svc.SetChannel(ChannelWindows); err != nil {
		t.Fatal(err)
	}
	w.beatAt(t, "2026-12-22 20:00:00")
	w.wantSends(t)
	w.checkErr = nil
	w.beatAt(t, "2026-12-22 20:01:00")
	w.wantSends(t, "2026-12-22 20:00")
	w.beatAt(t, "2026-12-22 20:02:00")
	if w.checks != 2 {
		t.Fatalf("read the times %d times, want 2: once failed, once for the day", w.checks)
	}
}

func chosenFile(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "reminders.json")
	if err := os.WriteFile(path, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestService_ChooseRefusedFile(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.refuse = true
	got, err := w.svc.Choose(chosenFile(t))
	if err != nil || got.Check.OK || !slices.Equal(got.Check.Errors, []string{"設定檔有錯"}) {
		t.Fatalf("Choose = %+v, %v; want the script's errors", got, err)
	}
}

func TestService_ChooseRejectsNonLocalPath(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	localpath.CheckFn = localpath.CheckWindowsPath
	if _, err := w.svc.Choose(`\\host\share\reminders.json`); !errors.Is(err, localpath.ErrNotLocal) {
		t.Fatalf("Choose = %v, want ErrNotLocal", err)
	}
}

func TestService_NeedsAFile(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	if err := os.Remove(w.svc.snapshot()); err != nil {
		t.Fatal(err)
	}
	if err := w.svc.SetChannel(ChannelWindows); !errors.Is(err, ErrNoFile) {
		t.Errorf("SetChannel = %v, want ErrNoFile", err)
	}
	w.svc.prefs.Channel = ChannelWindows
	if _, err := w.svc.SendTest(); !errors.Is(err, ErrNoFile) {
		t.Errorf("SendTest = %v, want ErrNoFile", err)
	}
	o, err := w.svc.Overview()
	if err != nil || w.svc.State().HasFile || o.Check.Preview == nil || o.Check.Errors == nil {
		t.Errorf("Overview = %+v, %v; want no file and empty lists", o, err)
	}
}

func TestService_SaveFailureKeepsState(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.store.err = errors.New("disk full")
	if err := w.svc.SetChannel(ChannelWindows); !errors.Is(err, w.store.err) {
		t.Fatalf("SetChannel = %v, want the save error", err)
	}
	if w.sched.beat != nil || w.svc.prefs.Channel != ChannelOff {
		t.Fatal("reminders turned on although the setting was not saved")
	}
}

func TestService_NoFolder(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.svc.client.dir = ""
	if _, err := w.svc.Overview(); !errors.Is(err, errNoDir) {
		t.Fatalf("Overview = %v, want errNoDir", err)
	}
}

func TestMainWiring(t *testing.T) {
	src, err := os.ReadFile("../../main.go")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"reminders.NewService(remindersDir, settingsFile, mgr, emitRemindersChanged)",
		"emit(reminders.ChangedEvent, nil)",
		"application.NewServiceWithOptions(remindersSvc, diag.ServiceOptions)",
	} {
		if !strings.Contains(string(src), want) {
			t.Errorf("main.go no longer contains %q", want)
		}
	}
}

func TestService_TestMessage(t *testing.T) {
	tests := []struct {
		name    string
		channel Channel
		discord Discord
		wantErr error
		webhook bool
	}{
		{"off", ChannelOff, mine, ErrOff, false},
		{"windows", ChannelWindows, mine, nil, false},
		{"discord", ChannelDiscord, mine, nil, true},
		{"discord without a webhook", ChannelDiscord, Discord{}, ErrNoWebhook, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `[]`)
			w.save(t, tc.channel, tc.discord)
			w.list(t, withWebhook)
			sent, webhook := false, false
			w.svc.client.run = func(_ context.Context, _ string, args ...string) (deelevate.Result, error) {
				if slices.Contains(args, "-Test") {
					sent, webhook = true, strings.Contains(w.snapshot(t), "webhook")
				}
				return deelevate.Result{Stdout: []byte(`{"ok":true}`)}, nil
			}
			_, err := w.svc.SendTest()
			if !errors.Is(err, tc.wantErr) || sent != (tc.wantErr == nil) || webhook != tc.webhook {
				t.Fatalf("SendTest = %v, sent = %v, with a webhook = %v; want %v, %v", err, sent, webhook, tc.wantErr, tc.webhook)
			}
		})
	}
}

func TestService_ReloadsUnreadableSettings(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	saved := Prefs{Channel: ChannelWindows, MidnightDone: "2026-12-22", FileName: "reminders.json"}
	w.store.prefs, w.store.loadErr = saved, errors.New("locked")
	now := w.svc.now
	w.svc = newService(w.svc.client, w.store, w.sched)
	w.svc.now = now
	w.svc.resume()
	if w.svc.State().Channel != ChannelOff || w.sched.beat != nil {
		t.Fatal("reminders run although the settings could not be read")
	}
	w.store.loadErr = nil
	if err := w.svc.SetCardHidden(true); err != nil {
		t.Fatal(err)
	}
	saved.CardHidden, saved.List = true, ListCustom
	if !reflect.DeepEqual(w.store.prefs, saved) || w.sched.beat == nil {
		t.Fatalf("saved prefs = %+v, running = %v; want %+v and running", w.store.prefs, w.sched.beat != nil, saved)
	}
}

func TestService_SavesNothingOverUnreadSettings(t *testing.T) {
	for name, save := range map[string]func(*Service) error{
		"tick a to-do":       func(s *Service) error { return s.SetTaskDone("2026-12-22", "週王", true) },
		"hide the card":      func(s *Service) error { return s.SetCardHidden(true) },
		"dismiss the note":   (*Service).DismissTasksRemoved,
		"turn reminders off": func(s *Service) error { return s.SetChannel(ChannelOff) },
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `[]`)
			saved := Prefs{Channel: ChannelDiscord, List: ListCustom, FileName: "my.json", TasksRemoved: 2}
			locked := errors.New("locked")
			w.store.prefs, w.store.loadErr = saved, locked
			w.restart()
			if err := save(w.svc); !errors.Is(err, locked) {
				t.Errorf("error = %v, want the load error", err)
			}
			if !reflect.DeepEqual(w.store.prefs, saved) {
				t.Errorf("saved prefs = %+v, want %+v", w.store.prefs, saved)
			}
		})
	}
}

func TestClient_OpensOnlyItsTwoPagesInTheBrowser(t *testing.T) {
	var exe string
	var got []string
	c := &Client{
		explorer: func() (string, error) { return "explorer", nil },
		run: func(_ context.Context, name string, args ...string) (deelevate.Result, error) {
			exe, got = name, args
			return deelevate.Result{ExitCode: 1}, nil
		},
	}
	tests := []struct {
		name string
		open func(context.Context) error
		want string
	}{
		{"the reminders web page", c.OpenEditor, "https://haohow123.github.io/windows-discord-reminders/"},
		{"the launcher's latest release", c.OpenReleases, "https://github.com/haohow123/beanfun-launcher/releases/latest"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if err := tc.open(t.Context()); err != nil || exe != "explorer" || !slices.Equal(got, []string{tc.want}) {
				t.Fatalf("opened %q %q, err %v", exe, got, err)
			}
		})
	}
}

func TestService_CanTurnOffWithoutScripts(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	if err := w.svc.SetChannel(ChannelWindows); err != nil {
		t.Fatal(err)
	}
	w.svc.client.powershell = func() (string, error) { return "", errors.New("gone") }
	if _, err := w.svc.Overview(); err == nil {
		t.Fatal("Overview succeeded without PowerShell")
	}
	if got := w.svc.State(); !reflect.DeepEqual(got, State{HasFile: true, Channel: ChannelWindows, Done: []string{}}) {
		t.Fatalf("State = %+v", got)
	}
	if err := w.svc.SetChannel(ChannelOff); err != nil || w.svc.State().Channel != ChannelOff {
		t.Fatalf("SetChannel(ChannelOff) = %v, state %+v", err, w.svc.State())
	}
}

func TestService_ReportsChanges(t *testing.T) {
	w := newWorld(t, "2026-12-22 23:59:00", `["00:05"]`)
	changed := 0
	w.svc.onChanged = func() { changed++ }
	if err := w.svc.SetChannel(ChannelWindows); err != nil {
		t.Fatal(err)
	}
	for _, step := range []struct {
		at   string
		want int
	}{
		{"2026-12-22 23:59:01", 1},
		{"2026-12-22 23:59:59", 1},
		{"2026-12-23 00:00:00", 3},
		{"2026-12-23 00:04:00", 3},
		{"2026-12-23 00:05:00", 4},
	} {
		w.beatAt(t, step.at)
		if changed != step.want {
			t.Fatalf("%s: %d changes reported, want %d", step.at, changed, step.want)
		}
	}
}

func TestService_RemembersChosenFile(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	if _, err := w.svc.Choose(chosenFile(t)); err != nil {
		t.Fatal(err)
	}
	want := State{HasFile: true, FileName: "reminders.json", ChosenOn: "2026-12-22", List: ListCustom, HasCustom: true, Done: []string{}}
	if got := w.svc.State(); !reflect.DeepEqual(got, want) {
		t.Fatalf("State = %+v, want %+v", got, want)
	}
	w.refuse = true
	w.now = clock(t, "2026-12-25 12:00:00")
	if _, err := w.svc.Choose(chosenFile(t)); err != nil {
		t.Fatal(err)
	}
	want.Refused = []string{"設定檔有錯"}
	if got := w.svc.State(); !reflect.DeepEqual(got, want) {
		t.Fatalf("State after a refused file = %+v, want %+v", got, want)
	}
	if w.store.prefs.FileName != "reminders.json" || w.store.prefs.Channel != ChannelOff {
		t.Fatalf("saved prefs = %+v", w.store.prefs)
	}
}

func TestService_HidesCard(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	if err := w.svc.SetCardHidden(true); err != nil || !w.store.prefs.CardHidden {
		t.Fatalf("SetCardHidden = %v, saved %+v", err, w.store.prefs)
	}
	w.store.err = errors.New("disk full")
	if err := w.svc.SetCardHidden(false); err == nil || !w.svc.State().CardHidden {
		t.Fatalf("SetCardHidden = %v, state %+v; want the save error and no change", err, w.svc.State())
	}
}

func TestCheckResult_Counts(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[],"counts":{"items":12,"events":2}`)
	o, err := w.svc.Overview()
	if err != nil || o.Check.Counts == nil || *o.Check.Counts != (Counts{Items: 12, Events: 2}) {
		t.Fatalf("Overview = %+v, %v; want 12 items and 2 events", o.Check, err)
	}
}
