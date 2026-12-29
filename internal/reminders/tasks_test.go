package reminders

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"sync"
	"testing"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
)

func (w *world) changeTasks(args []string) (deelevate.Result, error) {
	w.tasks = append(w.tasks, "uninstall "+filepath.Base(argAfter(args, "-SnapshotPath")))
	if w.onTasks != nil {
		if out := w.onTasks(); out != "" {
			return deelevate.Result{Stdout: []byte(out), ExitCode: 1}, nil
		}
	}
	w.details = ""
	return deelevate.Result{Stdout: []byte(`{"ok":true,"errors":[],"removed":2}`)}, nil
}

func taskDetails(script, config string, names ...string) string {
	var list []map[string]any
	for _, name := range names {
		list = append(list, map[string]any{"name": name, "script": script, "config": config, "log": nil, "removable": true})
	}
	out, _ := json.Marshal(list)
	return string(out)
}

func (w *world) ownDetails(names ...string) string {
	dir := w.svc.client.dir
	return taskDetails(filepath.Join(dir, sendScript), filepath.Join(dir, installedName), names...)
}

func (w *world) wantTasks(t *testing.T, want ...string) {
	t.Helper()
	if !slices.Equal(w.tasks, want) {
		t.Fatalf("task changes = %q, want %q", w.tasks, want)
	}
}

const elsewhere = `D:\tools\windows-discord-reminders\send.ps1`

func TestOverview_WhoseTasks(t *testing.T) {
	tests := []struct {
		name    string
		details func(w *world) string
		want    Tasks
	}{
		{"none", func(*world) string { return "" }, Tasks{Owner: TasksNone, Times: []string{}}},
		{
			"the launcher's",
			func(w *world) string { return w.ownDetails("20-00", "00-00") },
			Tasks{Owner: TasksLauncher, Count: 2, Times: []string{"00:00", "20:00"}},
		},
		{
			"the launcher's scripts with another file",
			func(w *world) string {
				return taskDetails(filepath.Join(w.svc.client.dir, sendScript), `D:\mine.json`, "20-00")
			},
			Tasks{Owner: TasksOther, Count: 2, Times: []string{"20:00"}},
		},
		{
			"from the reminders repository",
			func(*world) string { return taskDetails(elsewhere, `D:\x.json`, "20-00") },
			Tasks{Owner: TasksOther, Count: 2, Times: []string{"20:00"}},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `["00:00","20:00"]`)
			w.details = tt.details(w)
			o, err := w.svc.Overview()
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(o.Tasks, tt.want) {
				t.Errorf("tasks = %+v, want %+v", o.Tasks, tt.want)
			}
		})
	}
}

func mixedDetails(w *world) string {
	own, other := w.ownDetails("00-00"), taskDetails(elsewhere, `D:\x.json`, "20-00")
	return own[:len(own)-1] + "," + other[1:]
}

func TestRetireOwnTasks(t *testing.T) {
	const today = "2026-12-22"
	own := func(w *world) string { return w.ownDetails("00-00", "20-00") }
	none := func(*world) string { return "" }
	failed := func(*world) string { return `{"ok":false,"errors":["x"]}` }
	removal := []string{"uninstall installed.json"}
	tests := []struct {
		name      string
		before    Prefs
		details   func(*world) string
		noFile    bool
		onTasks   func(*world) string
		statusErr bool
		wantTasks []string
		want      Prefs
	}{
		{
			name: "the launcher's", before: Prefs{TasksVersion: "x"}, details: own,
			wantTasks: removal, want: Prefs{Channel: ChannelWindows, MidnightDone: today, TasksRemoved: 2},
		},
		{
			name: "the launcher's, already sending", before: Prefs{Channel: ChannelWindows, MidnightDone: "2026-12-21", TasksVersion: "x"}, details: own,
			wantTasks: removal, want: Prefs{Channel: ChannelWindows, MidnightDone: today, TasksRemoved: 2},
		},
		{
			name: "the launcher's, no file", before: Prefs{TasksVersion: "x"}, details: own, noFile: true,
			wantTasks: removal, want: Prefs{TasksRemoved: 2},
		},
		{
			name: "removal fails", before: Prefs{TasksVersion: "x"}, details: own, onTasks: failed,
			wantTasks: removal, want: Prefs{TasksVersion: "x"},
		},
		{
			name: "removal reports a failure but nothing is left", before: Prefs{TasksVersion: "x"}, details: own,
			onTasks:   func(w *world) string { w.details = ""; return failed(w) },
			wantTasks: removal, want: Prefs{Channel: ChannelWindows, MidnightDone: today, TasksRemoved: 2},
		},
		{
			name: "mixed with tasks from elsewhere", before: Prefs{TasksVersion: "x"}, details: mixedDetails,
		},
		{
			name: "deleted by the user", before: Prefs{TasksVersion: "x"}, details: none,
		},
		{
			name: "a removal cut short", before: Prefs{TasksVersion: "x", TasksChange: "remove"}, details: none,
			want: Prefs{Channel: ChannelWindows, MidnightDone: today},
		},
		{
			name: "an install cut short", before: Prefs{TasksChange: "install"}, details: none,
			want: Prefs{Channel: ChannelWindows, MidnightDone: today},
		},
		{
			name: "Windows does not answer", before: Prefs{TasksVersion: "x"}, details: own, statusErr: true,
			want: Prefs{TasksVersion: "x"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := newWorld(t, today+" 12:00:00", `["00:00","20:00"]`)
			w.details, w.statusErr = tt.details(w), tt.statusErr
			if tt.onTasks != nil {
				w.onTasks = func() string { return tt.onTasks(w) }
			}
			if tt.noFile {
				if err := os.Remove(w.svc.snapshot()); err != nil {
					t.Fatal(err)
				}
			}
			w.store.prefs, w.svc.prefs = tt.before, tt.before
			changes := 0
			w.svc.onChanged = func() { changes++ }
			if !tt.noFile {
				tt.want.List = ListCustom
			}
			w.svc.resume()
			w.wantTasks(t, tt.wantTasks...)
			if !reflect.DeepEqual(w.store.prefs, tt.want) {
				t.Errorf("saved prefs = %+v, want %+v", w.store.prefs, tt.want)
			}
			if got := w.svc.State().TasksRemoved; got != tt.want.TasksRemoved {
				t.Errorf("State says %d tasks removed, want %d", got, tt.want.TasksRemoved)
			}
			if (w.sched.beat != nil) != (tt.want.Channel != ChannelOff) {
				t.Errorf("sending = %v, want %v", w.sched.beat != nil, (tt.want.Channel != ChannelOff))
			}
			if changes != 1 {
				t.Errorf("told the UI %d times, want 1", changes)
			}
			if tt.want.Channel != ChannelOff {
				w.beatAt(t, today+" 12:01:00")
				w.wantSends(t)
			}
		})
	}
}

func TestRetireOwnTasks_NeverInstalledStartsNothing(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.details = w.ownDetails("20-00")
	w.svc.client.run = func(context.Context, string, ...string) (deelevate.Result, error) {
		t.Error("a script ran although the launcher installed no tasks")
		return deelevate.Result{}, nil
	}
	w.svc.resume()
}

func TestRetireOwnTasks_RecordsTheRemovalBeforeIt(t *testing.T) {
	t.Run("so an interruption is finished later", func(t *testing.T) {
		w := newWorld(t, "2026-12-22 12:00:00", `[]`)
		w.details, w.svc.prefs.TasksVersion = w.ownDetails("20-00"), "x"
		var during Prefs
		w.onTasks = func() string { during = w.store.prefs; return "" }
		w.svc.resume()
		if during.TasksChange != "remove" {
			t.Errorf("prefs while removing = %+v, want the removal recorded", during)
		}
	})
	t.Run("and removes nothing when it cannot", func(t *testing.T) {
		w := newWorld(t, "2026-12-22 12:00:00", `[]`)
		w.details, w.svc.prefs.TasksVersion = w.ownDetails("20-00"), "x"
		w.store.err = errors.New("disk full")
		w.svc.resume()
		w.wantTasks(t)
	})
}

func TestRetireOwnTasks_WaitsForReadableSettings(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.details = w.ownDetails("20-00")
	w.store.prefs, w.store.loadErr = Prefs{TasksVersion: "x"}, errors.New("locked")
	w.svc.prefs, w.svc.unread = Prefs{}, w.store.loadErr
	w.svc.resume()
	w.svc.State()
	w.wantTasks(t)
	w.store.loadErr = nil
	w.svc.State()
	w.wantTasks(t, "uninstall installed.json")
	if got := w.svc.State().TasksRemoved; got != 2 {
		t.Errorf("State says %d tasks removed, want 2", got)
	}
}

func TestRetireOwnTasks_DeletesTheCopyOfTasksTheUserDeleted(t *testing.T) {
	for _, tasks := range []TaskOwner{TasksNone, TasksOther} {
		t.Run(string(tasks), func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `[]`)
			w.svc.prefs.TasksVersion = "x"
			if tasks == TasksOther {
				w.details = mixedDetails(w)
			}
			if err := os.WriteFile(w.svc.installed(), []byte("{}"), 0o600); err != nil {
				t.Fatal(err)
			}
			w.svc.resume()
			_, err := os.Stat(w.svc.installed())
			if kept := err == nil; kept != (tasks == TasksOther) {
				t.Errorf("installed.json kept = %v with owner %q", kept, tasks)
			}
		})
	}
}

func TestRetireOwnTasks_KeepsTheUsersOffPressedMeanwhile(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.details = w.ownDetails("20-00")
	w.svc.prefs = Prefs{Channel: ChannelWindows, TasksVersion: "x"}
	var background sync.WaitGroup
	w.onTasks = func() string {
		w.svc.spawn = func(f func()) { background.Go(f) }
		if err := w.svc.SetChannel(ChannelOff); err != nil {
			t.Error(err)
		}
		return ""
	}
	w.svc.resume()
	background.Wait()
	if got := w.store.prefs; got.Channel != ChannelOff || got.TasksRemoved != 2 || w.sched.beat != nil {
		t.Errorf("prefs = %+v, sending = %v; want the tasks removed and reminders off", got, w.sched.beat != nil)
	}
}

func TestRetireOwnTasks_NothingIsSentBeforeItEnds(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["00:00"]`)
	w.details = w.ownDetails("00-00")
	w.svc.prefs = Prefs{Channel: ChannelWindows, MidnightDone: "2026-12-21", TasksVersion: "x"}
	w.onTasks = func() string {
		if w.sched.beat != nil {
			t.Error("the launcher looks for reminders to send while the old tasks are being removed")
		}
		return ""
	}
	starts := 0
	w.sched.onStart = func() {
		starts++
		if got := w.store.prefs.MidnightDone; got != "2026-12-22" {
			t.Errorf("sending starts with 00:00 handled on %q, want today", got)
		}
	}
	w.svc.resume()
	if starts != 1 {
		t.Errorf("sending started %d times, want once: a second start cancels the first read", starts)
	}
	w.beatAt(t, "2026-12-22 12:01:00")
	w.wantSends(t)
}

func TestRetireOwnTasks_DeletesTheCopyAFailedRemovalLeft(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.details, w.svc.prefs.TasksVersion = w.ownDetails("20-00"), "x"
	if err := os.WriteFile(w.svc.installed(), []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	w.onTasks = func() string { w.details = ""; return `{"ok":false,"errors":["x"]}` }
	w.svc.resume()
	if _, err := os.Stat(w.svc.installed()); err == nil {
		t.Error("installed.json is still there although its tasks are gone")
	}
}

func TestDismissTasksRemoved(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.svc.prefs.TasksRemoved = 3
	w.store.err = errors.New("disk full")
	if err := w.svc.DismissTasksRemoved(); !errors.Is(err, w.store.err) || w.svc.State().TasksRemoved != 3 {
		t.Fatalf("DismissTasksRemoved = %v, state %+v; want the save error and no change", err, w.svc.State())
	}
	w.store.err, w.store.prefs.TasksRemoved = nil, 3
	if err := w.svc.DismissTasksRemoved(); err != nil || w.svc.State().TasksRemoved != 0 || w.store.prefs.TasksRemoved != 0 {
		t.Fatalf("DismissTasksRemoved = %v, saved %+v", err, w.store.prefs)
	}
}
