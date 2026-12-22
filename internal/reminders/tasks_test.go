package reminders

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	module "github.com/haohow123/windows-discord-reminders"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
)

func (w *world) changeTasks(args []string) (deelevate.Result, error) {
	reply := func(s string) (deelevate.Result, error) { return deelevate.Result{Stdout: []byte(s)}, nil }
	snapshot := argAfter(args, "-SnapshotPath")
	if w.onTasks != nil {
		if out := w.onTasks(); out != "" {
			return deelevate.Result{Stdout: []byte(out), ExitCode: 1}, nil
		}
	}
	if slices.Contains(args, "-LogPath") {
		w.tasks = append(w.tasks, "install "+filepath.Base(argAfter(args, "-ConfigPath")))
		content, err := os.ReadFile(argAfter(args, "-ConfigPath"))
		if err != nil {
			return deelevate.Result{}, err
		}
		if err := os.WriteFile(snapshot, content, 0o600); err != nil {
			return deelevate.Result{}, err
		}
		w.details = w.ownDetails(true, "00-00", "20-00")
		return reply(`{"ok":true,"channel":"windows","tasks":2}`)
	}
	w.tasks = append(w.tasks, "uninstall "+filepath.Base(snapshot))
	w.details = ""
	return reply(`{"ok":true,"errors":[],"removed":2}`)
}

func taskDetails(script, config string, removable any, names ...string) string {
	var list []map[string]any
	for _, name := range names {
		list = append(list, map[string]any{"name": name, "script": script, "config": config, "log": nil, "removable": removable})
	}
	out, _ := json.Marshal(list)
	return string(out)
}

func (w *world) ownDetails(removable any, names ...string) string {
	dir := w.svc.client.dir
	return taskDetails(filepath.Join(dir, sendScript), filepath.Join(dir, installedName), removable, names...)
}

func (w *world) wantTasks(t *testing.T, want ...string) {
	t.Helper()
	if !slices.Equal(w.tasks, want) {
		t.Fatalf("task changes = %q, want %q", w.tasks, want)
	}
}

func (w *world) writeInstalled(t *testing.T, content string) {
	t.Helper()
	if err := os.WriteFile(w.svc.installed(), []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestOverview_WhoseTasks(t *testing.T) {
	const elsewhere = `D:\tools\windows-discord-reminders\send.ps1`
	tests := []struct {
		name      string
		details   func(w *world) string
		installed string
		want      Tasks
	}{
		{name: "none", details: func(*world) string { return "" }, want: Tasks{Owner: TasksNone, Times: []string{}}},
		{
			name:    "the launcher's, up to date",
			details: func(w *world) string { return w.ownDetails(true, "20-00", "00-00") }, installed: "{}",
			want: Tasks{Owner: TasksLauncher, Count: 2, Times: []string{"00:00", "20:00"}},
		},
		{
			name:    "the launcher's, another file chosen since",
			details: func(w *world) string { return w.ownDetails(true, "20-00", "00-00") }, installed: `{"old":1}`,
			want: Tasks{Owner: TasksLauncher, Count: 2, Times: []string{"00:00", "20:00"}, Stale: true},
		},
		{
			name:    "the launcher's, its copy of the file is gone",
			details: func(w *world) string { return w.ownDetails(true, "20-00", "00-00") },
			want:    Tasks{Owner: TasksLauncher, Count: 2, Times: []string{"00:00", "20:00"}, Stale: true},
		},
		{
			name:    "the launcher's, a time is missing",
			details: func(w *world) string { return w.ownDetails(true, "00-00") }, installed: "{}",
			want: Tasks{Owner: TasksLauncher, Count: 2, Times: []string{"00:00"}, Stale: true},
		},
		{
			name: "the launcher's scripts with another file",
			details: func(w *world) string {
				return taskDetails(filepath.Join(w.svc.client.dir, sendScript), `D:\mine.json`, true, "20-00")
			},
			want: Tasks{Owner: TasksOther, Count: 2, Times: []string{"20:00"}, Script: "own"},
		},
		{
			name:    "from the reminders repository",
			details: func(*world) string { return taskDetails(elsewhere, `D:\x.json`, true, "20-00") },
			want:    Tasks{Owner: TasksOther, Count: 2, Times: []string{"20:00"}, Script: elsewhere},
		},
		{
			name:    "installed by an administrator",
			details: func(*world) string { return taskDetails(elsewhere, `D:\x.json`, false, "20-00") },
			want:    Tasks{Owner: TasksOther, Count: 2, Times: []string{"20:00"}, Script: elsewhere, Locked: true},
		},
		{
			name:    "rights unknown",
			details: func(*world) string { return taskDetails(elsewhere, `D:\x.json`, nil, "20-00") },
			want:    Tasks{Owner: TasksOther, Count: 2, Times: []string{"20:00"}, Script: elsewhere, Locked: true},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `["00:00","20:00"]`)
			w.details = tt.details(w)
			w.svc.prefs.TasksVersion = scriptsVersion()
			if tt.installed != "" {
				w.writeInstalled(t, tt.installed)
			}
			if tt.want.Script == "own" {
				tt.want.Script = filepath.Join(w.svc.client.dir, sendScript)
			}
			o, err := w.svc.Overview()
			if err != nil {
				t.Fatal(err)
			}
			got, want := o.Tasks, tt.want
			if !slices.Equal(got.Times, want.Times) || got.Times == nil {
				t.Errorf("times = %q, want %q", got.Times, want.Times)
			}
			got.Times, want.Times = nil, nil
			if got.Owner != want.Owner || got.Count != want.Count || got.Script != want.Script || got.Locked != want.Locked || got.Stale != want.Stale {
				t.Errorf("tasks = %+v, want %+v", got, want)
			}
		})
	}
}

func TestInstallTasks_TurnsLauncherSendingOff(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["00:00","20:00"]`)
	if err := w.svc.SetEnabled(true); err != nil {
		t.Fatal(err)
	}
	r, err := w.svc.InstallTasks(TasksNone)
	if err != nil || !r.OK || r.Tasks != 2 {
		t.Fatalf("InstallTasks = %+v, %v", r, err)
	}
	w.wantTasks(t, "install snapshot.json")
	if w.store.prefs.Enabled || w.sched.beat != nil {
		t.Error("the launcher still sends next to the tasks")
	}
	if !w.svc.State().Scheduled {
		t.Error("State does not say the reminders are scheduled")
	}
	if w.store.prefs.TasksVersion != scriptsVersion() {
		t.Errorf("tasks version = %q, want %q", w.store.prefs.TasksVersion, scriptsVersion())
	}
	o, err := w.svc.Overview()
	if err != nil || o.Tasks.Owner != TasksLauncher || o.Tasks.Stale {
		t.Errorf("after installing, tasks = %+v, %v", o.Tasks, err)
	}
}

func TestTasks_RefuseWhatTheUserDidNotSee(t *testing.T) {
	elsewhere := func(removable any) func(*world) string {
		return func(*world) string { return taskDetails(`D:\r\send.ps1`, `D:\r\x.json`, removable, "20-00") }
	}
	none := func(*world) string { return "" }
	tests := []struct {
		name    string
		details func(*world) string
		seen    TaskOwner
		want    error
	}{
		{"tasks from elsewhere appeared", elsewhere(true), TasksNone, ErrTasksOwner},
		{"tasks disappeared", none, TasksOther, ErrTasksOwner},
		{"administrator's tasks", elsewhere(false), TasksOther, ErrTasksLocked},
		{"rights unknown", elsewhere(nil), TasksOther, ErrTasksLocked},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
			w.details = tt.details(w)
			if _, err := w.svc.InstallTasks(tt.seen); !errors.Is(err, tt.want) {
				t.Errorf("InstallTasks = %v, want %v", err, tt.want)
			}
			if _, err := w.svc.RemoveTasks(tt.seen, true); !errors.Is(err, tt.want) {
				t.Errorf("RemoveTasks = %v, want %v", err, tt.want)
			}
			w.wantTasks(t)
			if w.store.prefs.Enabled {
				t.Error("a refused change turned the launcher's sending on")
			}
		})
	}
}

func TestInstallTasks_ChangesNothingWhenItCannotBeRecorded(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
	w.store.err = errors.New("disk full")
	if _, err := w.svc.InstallTasks(TasksNone); !errors.Is(err, w.store.err) {
		t.Fatalf("InstallTasks = %v, want the save error", err)
	}
	w.wantTasks(t)
}

func TestInstallTasks_RefusedFileKeepsLauncherSending(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
	if err := w.svc.SetEnabled(true); err != nil {
		t.Fatal(err)
	}
	w.refuse = true
	r, err := w.svc.InstallTasks(TasksNone)
	if err != nil || r.OK || !slices.Equal(r.Errors, []string{"設定檔有錯"}) {
		t.Fatalf("InstallTasks = %+v, %v; want the script's errors", r, err)
	}
	if !w.store.prefs.Enabled {
		t.Error("a failed install turned reminders off")
	}
}

func TestInstallTasks_FailedReinstallIsRetriedLater(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
	w.details = w.ownDetails(true, "20-00")
	w.svc.prefs.TasksVersion = "old"
	w.refuse = true
	if r, err := w.svc.InstallTasks(TasksLauncher); err != nil || r.OK {
		t.Fatalf("InstallTasks = %+v, %v; want a refusal", r, err)
	}
	if got := w.store.prefs.TasksVersion; got != "old" {
		t.Errorf("tasks version = %q, want the one the tasks still have", got)
	}
}

func TestRemoveTasks_SaysWhenTheLauncherDoesNotResume(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
	w.details = w.ownDetails(true, "20-00")
	w.onTasks = func() string { w.store.err = errors.New("disk full"); return "" }
	_, err := w.svc.RemoveTasks(TasksLauncher, true)
	if !errors.Is(err, ErrNotResumed) || !errors.Is(err, w.store.err) {
		t.Fatalf("RemoveTasks = %v, want ErrNotResumed and the save error", err)
	}
	w.wantTasks(t, "uninstall installed.json")
}

func TestInstallTasks_NeedsAFile(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	if err := os.Remove(w.svc.snapshot()); err != nil {
		t.Fatal(err)
	}
	if _, err := w.svc.InstallTasks(TasksNone); !errors.Is(err, ErrNoFile) {
		t.Fatalf("InstallTasks = %v, want ErrNoFile", err)
	}
}

func TestRemoveTasks_LauncherTakesOver(t *testing.T) {
	for _, owner := range []TaskOwner{TasksLauncher, TasksOther} {
		t.Run(string(owner), func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `["00:00","20:00"]`)
			w.details = w.ownDetails(true, "20-00")
			if owner == TasksOther {
				w.details = taskDetails(`D:\r\send.ps1`, `D:\r\x.json`, true, "20-00")
			}
			w.svc.prefs.TasksVersion = "old"
			r, err := w.svc.RemoveTasks(owner, true)
			if err != nil || !r.OK || r.Removed != 2 {
				t.Fatalf("RemoveTasks = %+v, %v", r, err)
			}
			w.wantTasks(t, "uninstall installed.json")
			if !w.store.prefs.Enabled || w.sched.beat == nil {
				t.Error("nothing sends after the tasks are gone")
			}
			if w.store.prefs.TasksVersion != "" {
				t.Error("the removed tasks are still recorded")
			}
			w.beatAt(t, "2026-12-22 12:01:00")
			w.wantSends(t)
		})
	}
}

func TestRemoveTasks_WithoutAFileStaysOff(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.details = w.ownDetails(true, "20-00")
	if err := os.Remove(w.svc.snapshot()); err != nil {
		t.Fatal(err)
	}
	if r, err := w.svc.RemoveTasks(TasksLauncher, true); err != nil || !r.OK {
		t.Fatalf("RemoveTasks = %+v, %v", r, err)
	}
	if w.store.prefs.Enabled {
		t.Error("reminders turned on without a file")
	}
}

func TestRemoveTasks_ResumeDecidesWhetherTheLauncherSends(t *testing.T) {
	for _, resume := range []bool{true, false} {
		t.Run(fmt.Sprint(resume), func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
			w.details = w.ownDetails(true, "20-00")
			if r, err := w.svc.RemoveTasks(TasksLauncher, resume); err != nil || !r.OK {
				t.Fatalf("RemoveTasks = %+v, %v", r, err)
			}
			w.wantTasks(t, "uninstall installed.json")
			if got := w.store.prefs; got.Enabled != resume || got.TasksChange != "" {
				t.Errorf("prefs = %+v, want enabled %v and no change under way", got, resume)
			}
		})
	}
}

func TestKeepTasksCurrent(t *testing.T) {
	tests := []struct {
		name        string
		version     string
		details     func(*world) string
		installed   string
		refuse      bool
		wantTasks   []string
		wantVersion string
	}{
		{name: "never installed", details: func(*world) string { return "" }},
		{
			name: "same scripts", version: scriptsVersion(), installed: "{}",
			details: func(w *world) string { return w.ownDetails(true, "20-00") }, wantVersion: scriptsVersion(),
		},
		{
			name: "new scripts", version: "old", installed: `{"kept":1}`,
			details:   func(w *world) string { return w.ownDetails(true, "20-00") },
			wantTasks: []string{"install installed.json"}, wantVersion: scriptsVersion(),
		},
		{
			name: "new scripts refuse the file", version: "old", installed: "{}", refuse: true,
			details: func(w *world) string { return w.ownDetails(true, "20-00") }, wantVersion: "old",
		},
		{
			name: "replaced by tasks from the repository", version: "old", installed: "{}",
			details: func(*world) string { return taskDetails(`D:\r\send.ps1`, `D:\r\x.json`, true, "20-00") },
		},
		{
			name: "cannot be deleted", version: "old", installed: "{}",
			details: func(w *world) string { return w.ownDetails(false, "20-00") }, wantVersion: "old",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
			w.details, w.refuse = tt.details(w), tt.refuse
			if tt.installed != "" {
				w.writeInstalled(t, tt.installed)
			}
			w.store.prefs.TasksVersion = tt.version
			w.svc.prefs.TasksVersion = tt.version
			w.svc.resume()
			w.wantTasks(t, tt.wantTasks...)
			if got := w.store.prefs.TasksVersion; got != tt.wantVersion {
				t.Errorf("tasks version = %q, want %q", got, tt.wantVersion)
			}
			if tt.version != "" {
				if _, err := os.Stat(filepath.Join(w.svc.client.dir, sendScript)); err != nil {
					t.Errorf("scripts not written back at startup: %v", err)
				}
			}
			if tt.installed != "" {
				got, err := os.ReadFile(w.svc.installed())
				if err != nil || string(got) != tt.installed {
					t.Errorf("installed file = %q, %v; want it unchanged", got, err)
				}
			}
		})
	}
}

func TestService_TestMessageWhileOwnTasksSend(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
	origRun := w.svc.client.run
	tested := 0
	w.svc.client.run = func(ctx context.Context, exe string, args ...string) (deelevate.Result, error) {
		if slices.Contains(args, "-Test") {
			tested++
			return deelevate.Result{Stdout: []byte(`{"ok":true,"channel":"discord"}`)}, nil
		}
		if slices.Contains(args, "-DryRun") {
			return deelevate.Result{Stdout: []byte(`{"ok":true,"channel":"discord","times":["20:00"]}`)}, nil
		}
		return origRun(ctx, exe, args...)
	}
	w.details = taskDetails(`D:\r\send.ps1`, `D:\r\x.json`, true, "20-00")
	if _, err := w.svc.SendTest(); !errors.Is(err, ErrOff) || tested != 0 {
		t.Fatalf("SendTest with someone else's tasks = %v (%d sent), want ErrOff", err, tested)
	}
	w.details = w.ownDetails(true, "20-00")
	if r, err := w.svc.SendTest(); err != nil || !r.OK || tested != 1 {
		t.Fatalf("SendTest with the launcher's tasks = %+v, %v (%d sent)", r, err, tested)
	}
}

const (
	registerFailed = `{"ok":false,"errors":["安裝失敗：x"]}`
	accessDenied   = `{"ok":false,"errors":["安裝失敗：沒有權限更動排程，可能是用系統管理員身分安裝的。請用系統管理員身分開啟 PowerShell，執行一次 uninstall.ps1。"]}`
)

func TestTasks_FailureAfterDeletingLeavesTheLauncherSending(t *testing.T) {
	tests := []struct {
		name   string
		before TaskOwner
		change func(*Service) error
		want   bool
	}{
		{"reinstalling", TasksLauncher, func(s *Service) error { _, err := s.InstallTasks(TasksLauncher); return err }, true},
		{"replacing", TasksOther, func(s *Service) error { _, err := s.InstallTasks(TasksOther); return err }, true},
		{"removing", TasksLauncher, func(s *Service) error { _, err := s.RemoveTasks(TasksLauncher, true); return err }, true},
		{"installing with reminders off", TasksNone, func(s *Service) error { _, err := s.InstallTasks(TasksNone); return err }, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
			switch tt.before {
			case TasksLauncher:
				w.details = w.ownDetails(true, "20-00")
			case TasksOther:
				w.details = taskDetails(`D:\r\send.ps1`, `D:\r\x.json`, true, "20-00")
			}
			w.onTasks = func() string { w.details = ""; return registerFailed }
			if err := tt.change(w.svc); err != nil {
				t.Fatal(err)
			}
			got := w.store.prefs
			if got.Enabled != tt.want || got.TasksVersion != "" || got.TasksChange != "" {
				t.Errorf("prefs = %+v, want enabled %v and nothing left to repair", got, tt.want)
			}
		})
	}
}

func TestInstallTasks_PartialInstallIsFinishedAtTheNextStart(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["00:00","20:00"]`)
	w.writeInstalled(t, "{}")
	w.onTasks = func() string { w.details = w.ownDetails(true, "00-00"); return registerFailed }
	if r, err := w.svc.InstallTasks(TasksNone); err != nil || r.OK {
		t.Fatalf("InstallTasks = %+v, %v", r, err)
	}
	if o, err := w.svc.Overview(); err != nil || !o.Tasks.Stale || !w.svc.State().Scheduled {
		t.Fatalf("a partial install is not shown: %+v, %v", o.Tasks, err)
	}
	w.onTasks = nil
	w.svc.resume()
	w.wantTasks(t, "install installed.json")
	if got := w.store.prefs.TasksVersion; got != scriptsVersion() {
		t.Errorf("tasks version = %q after the repair", got)
	}
}

func TestTasks_InterruptedChangeIsFinishedAtTheNextStart(t *testing.T) {
	tests := []struct {
		name        string
		change      string
		tasksLeft   bool
		installed   bool
		wantTasks   []string
		wantEnabled bool
	}{
		{"install, nothing registered yet", changeInstall, false, true, []string{"install installed.json"}, false},
		{"install, some registered", changeInstall, true, true, []string{"install installed.json"}, false},
		{"install, no usable file", changeInstall, false, false, nil, true},
		{"removal, everything deleted", changeRemove, false, false, nil, true},
		{"removal, some left", changeRemove, true, true, []string{"uninstall installed.json"}, true},
		{"stop, everything deleted", changeStop, false, false, nil, false},
		{"stop, some left", changeStop, true, true, []string{"uninstall installed.json"}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
			if tt.tasksLeft {
				w.details = w.ownDetails(true, "20-00")
			}
			if tt.installed {
				w.writeInstalled(t, "{}")
			} else {
				w.checkErr = errors.New("no file")
			}
			w.svc.prefs.TasksChange, w.svc.prefs.TasksVersion = tt.change, "old"
			w.svc.resume()
			w.wantTasks(t, tt.wantTasks...)
			if got := w.store.prefs; got.Enabled != tt.wantEnabled || got.TasksChange != "" {
				t.Errorf("prefs = %+v, want enabled %v and no change under way", got, tt.wantEnabled)
			}
		})
	}
}

func TestTasks_DeletedByTheUserStayDeleted(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
	w.writeInstalled(t, "{}")
	w.svc.prefs.TasksVersion = "old"
	w.svc.resume()
	w.wantTasks(t)
	if got := w.store.prefs; got.Enabled || got.TasksVersion != "" {
		t.Errorf("prefs = %+v, want reminders off", got)
	}
}

func TestInstallTasks_LetsASendInProgressFinish(t *testing.T) {
	w := newWorld(t, "2026-12-22 19:59:00", `["20:00"]`)
	if err := w.svc.SetEnabled(true); err != nil {
		t.Fatal(err)
	}
	sending := w.svc.sending
	if _, err := w.svc.InstallTasks(TasksNone); err != nil {
		t.Fatal(err)
	}
	if sending.Err() != nil {
		t.Error("installing cancelled a send in progress")
	}
	if w.sched.beat != nil {
		t.Error("the launcher keeps looking for reminders to send")
	}
}

func TestTasks_AccessDeniedDoesNotPassOnTheScriptsAdvice(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["20:00"]`)
	w.onTasks = func() string { return accessDenied }
	if _, err := w.svc.InstallTasks(TasksNone); !errors.Is(err, ErrTasksLocked) {
		t.Errorf("InstallTasks = %v, want ErrTasksLocked", err)
	}
	w.details = w.ownDetails(true, "20-00")
	if _, err := w.svc.RemoveTasks(TasksLauncher, true); !errors.Is(err, ErrTasksLocked) {
		t.Errorf("RemoveTasks = %v, want ErrTasksLocked", err)
	}
	lib, err := fs.ReadFile(module.Scripts, "lib.ps1")
	if err != nil || !strings.Contains(string(lib), deniedText) {
		t.Errorf("the module no longer says %q (%v)", deniedText, err)
	}
}
