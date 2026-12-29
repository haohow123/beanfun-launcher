package reminders

import (
	"errors"
	"os"
	"reflect"
	"slices"
	"testing"
)

const doneToday = "2026-12-30"

func TestSetTaskDone(t *testing.T) {
	tests := []struct {
		name        string
		before      Prefs
		day, task   string
		done        bool
		want        Prefs
		wantChanges int
	}{
		{
			name: "first tick",
			day:  doneToday, task: "週王", done: true,
			want: Prefs{DoneOn: doneToday, Done: []string{"週王"}},
		},
		{
			name:   "another tick",
			before: Prefs{DoneOn: doneToday, Done: []string{"週王"}},
			day:    doneToday, task: "神祕氣息", done: true,
			want: Prefs{DoneOn: doneToday, Done: []string{"週王", "神祕氣息"}},
		},
		{
			name:   "ticked twice",
			before: Prefs{DoneOn: doneToday, Done: []string{"週王"}},
			day:    doneToday, task: "週王", done: true,
			want: Prefs{DoneOn: doneToday, Done: []string{"週王"}},
		},
		{
			name:   "unticked",
			before: Prefs{DoneOn: doneToday, Done: []string{"週王", "神祕氣息"}},
			day:    doneToday, task: "週王",
			want: Prefs{DoneOn: doneToday, Done: []string{"神祕氣息"}},
		},
		{
			name:   "unticked without a tick",
			before: Prefs{DoneOn: doneToday, Done: []string{"週王"}},
			day:    doneToday, task: "神祕氣息",
			want: Prefs{DoneOn: doneToday, Done: []string{"週王"}},
		},
		{
			name:   "a new day starts empty",
			before: Prefs{DoneOn: "2026-12-29", Done: []string{"週王", "神祕氣息"}},
			day:    doneToday, task: "史詩副本", done: true,
			want: Prefs{DoneOn: doneToday, Done: []string{"史詩副本"}},
		},
		{
			name:   "the screen still shows yesterday",
			before: Prefs{DoneOn: "2026-12-29", Done: []string{"週王"}},
			day:    "2026-12-29", task: "神祕氣息", done: true,
			want:        Prefs{DoneOn: "2026-12-29", Done: []string{"週王"}},
			wantChanges: 1,
		},
		{
			name:   "other settings stay",
			before: Prefs{Channel: ChannelDiscord, List: ListCustom, FileName: "my.json", MidnightDone: doneToday},
			day:    doneToday, task: "週王", done: true,
			want: Prefs{
				Channel: ChannelDiscord, List: ListCustom, FileName: "my.json", MidnightDone: doneToday,
				DoneOn: doneToday, Done: []string{"週王"},
			},
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			w := newWorld(t, doneToday+" 00:00:05", `[]`)
			w.svc.prefs, w.store.prefs = tc.before, tc.before
			changes := 0
			w.svc.onChanged = func() { changes++ }
			if err := w.svc.SetTaskDone(tc.day, tc.task, tc.done); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(w.store.prefs, tc.want) {
				t.Errorf("saved prefs = %+v, want %+v", w.store.prefs, tc.want)
			}
			if got := w.svc.State(); got.DoneOn != tc.want.DoneOn || !slices.Equal(got.Done, tc.want.Done) {
				t.Errorf("State = %q %q, want %q %q", got.DoneOn, got.Done, tc.want.DoneOn, tc.want.Done)
			}
			if changes != tc.wantChanges {
				t.Errorf("told the UI %d times, want %d", changes, tc.wantChanges)
			}
			if len(w.sends) != 0 || w.checks != 0 {
				t.Errorf("a tick ran a script: %d checks, sends %q", w.checks, w.sends)
			}
		})
	}
}

func TestSetTaskDone_SaveFailureChangesNothing(t *testing.T) {
	for _, tc := range []struct {
		name string
		task string
		done bool
	}{
		{"tick", "史詩副本", true},
		{"untick", "週王", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := newWorld(t, doneToday+" 12:00:00", `[]`)
			for _, task := range []string{"週王", "神祕氣息", "紅月"} {
				if err := w.svc.SetTaskDone(doneToday, task, true); err != nil {
					t.Fatal(err)
				}
			}
			w.store.err = errors.New("disk full")
			if err := w.svc.SetTaskDone(doneToday, tc.task, tc.done); !errors.Is(err, w.store.err) {
				t.Fatalf("SetTaskDone = %v, want the save error", err)
			}
			want := []string{"週王", "神祕氣息", "紅月"}
			if got := w.svc.State().Done; !slices.Equal(got, want) {
				t.Errorf("State.Done = %q, want %q", got, want)
			}
			if !slices.Equal(w.store.prefs.Done, want) {
				t.Errorf("saved = %q, want %q", w.store.prefs.Done, want)
			}
		})
	}
}

func TestSetTaskDone_SurvivesARestart(t *testing.T) {
	w := newWorld(t, doneToday+" 12:00:00", `[]`)
	if err := w.svc.SetTaskDone(doneToday, "週王", true); err != nil {
		t.Fatal(err)
	}
	w.restart()
	if got := w.svc.State(); got.DoneOn != doneToday || !slices.Equal(got.Done, []string{"週王"}) {
		t.Fatalf("State after a restart = %q %q", got.DoneOn, got.Done)
	}
}

func TestSetTaskDone_SurvivesAnotherList(t *testing.T) {
	w, _ := freshWorld(t, doneToday+" 12:00:00", `[]`)
	w.choose(t, plainList)
	if err := w.svc.SetTaskDone(doneToday, "週王", true); err != nil {
		t.Fatal(err)
	}
	w.use(t, w.svc.UseDefaultList)
	if got := w.svc.State().Done; !slices.Equal(got, []string{"週王"}) {
		t.Fatalf("State.Done with another list = %q", got)
	}
}

func TestSetTaskDone_KeepsSettingsUnreadAtStartup(t *testing.T) {
	w := newWorld(t, doneToday+" 12:00:00", `[]`)
	saved := Prefs{
		Channel: ChannelWindows, MidnightDone: doneToday, List: ListCustom, FileName: "my.json",
		DoneOn: doneToday, Done: []string{"週王"},
	}
	w.store.prefs, w.store.loadErr = saved, errors.New("locked")
	w.restart()
	w.store.loadErr = nil
	if err := w.svc.SetTaskDone(doneToday, "神祕氣息", true); err != nil {
		t.Fatal(err)
	}
	saved.Done = []string{"週王", "神祕氣息"}
	if !reflect.DeepEqual(w.store.prefs, saved) {
		t.Fatalf("saved prefs = %+v, want %+v", w.store.prefs, saved)
	}
}

func TestWatchDay(t *testing.T) {
	type look struct {
		at   string
		want int
	}
	tests := []struct {
		name  string
		start string
		looks []look
	}{
		{"midnight", "2026-12-30 12:00:00", []look{
			{"2026-12-30 12:00:00", 0},
			{"2026-12-30 23:59:59", 0},
			{"2026-12-31 00:00:00", 1},
			{"2026-12-31 00:01:00", 1},
			{"2027-01-01 00:00:00", 2},
		}},
		{"started just before midnight", "2026-12-30 23:59:59", []look{{"2026-12-31 00:00:00", 1}}},
		{"asleep for days", "2026-12-30 12:00:00", []look{{"2027-01-02 09:30:00", 1}}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			w := newWorld(t, tc.start, `[]`)
			changes := 0
			w.svc.onChanged = func() { changes++ }
			w.svc.watchDay()
			w.svc.resume()
			if w.sched.beat != nil {
				t.Fatal("reminders are on, want them off")
			}
			for _, look := range tc.looks {
				w.now = clock(t, look.at)
				if next := w.sched.day(t.Context()); next <= 0 {
					t.Fatalf("%s: looks again in %v, want it to go on", look.at, next)
				}
				if changes != look.want {
					t.Fatalf("%s: told the UI %d times, want %d", look.at, changes, look.want)
				}
			}
		})
	}
}

func TestWatchDay_KeepsRunning(t *testing.T) {
	w, _ := freshWorld(t, doneToday+" 12:00:00", `[]`)
	w.svc.watchDay()
	w.choose(t, plainList)
	w.use(t, func() error { return w.svc.SetChannel(ChannelWindows) })
	w.use(t, w.svc.UseDefaultList)
	w.use(t, func() error { return w.svc.SetChannel(ChannelOff) })
	w.use(t, w.svc.StopDefaultList)
	if w.sched.day == nil {
		t.Fatal("changing the list or turning reminders off stopped it")
	}
}

func TestNewService_WatchesTheDayEvenWhenSettingsCannotBeRead(t *testing.T) {
	runAsSelf(t)
	sched := &fakeScheduler{}
	dir := t.TempDir()
	NewService(dir, &fakeStore{loadErr: errors.New("locked")}, sched, func() {})
	if sched.day == nil {
		t.Fatal("nothing notices a new day")
	}
	if left, err := os.ReadDir(dir); err != nil || len(left) != 0 {
		t.Fatalf("folder = %v, %v; want it untouched", left, err)
	}
}
