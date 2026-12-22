package reminders

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	module "github.com/haohow123/windows-discord-reminders"
)

const (
	installedName = "installed.json"

	changeInstall = "install"
	changeRemove  = "remove"
	changeStop    = "stop"

	versionIncomplete = "incomplete"

	deniedText = "沒有權限更動排程"
)

var (
	ErrTasksLocked = errors.New("reminders: tasks need an administrator to remove")
	ErrTasksOwner  = errors.New("reminders: tasks changed since they were read")
	ErrNotResumed  = errors.New("reminders: tasks removed but sending stays off")
)

type TaskOwner string

const (
	TasksNone     TaskOwner = "none"
	TasksLauncher TaskOwner = "launcher"
	TasksOther    TaskOwner = "other"
)

type Tasks struct {
	Owner  TaskOwner `json:"owner"`
	Count  int       `json:"count"`
	Times  []string  `json:"times"`
	Script string    `json:"script"`
	Locked bool      `json:"locked"`
	Stale  bool      `json:"stale"`
}

func (s *Service) installed() string {
	return filepath.Join(s.client.dir, installedName)
}

func (s *Service) describe(status StatusResult) Tasks {
	t := Tasks{Owner: TasksNone, Count: status.Tasks, Times: []string{}}
	if !status.Installed {
		return t
	}
	t.Owner = TasksLauncher
	if len(status.Details) == 0 {
		t.Owner, t.Locked = TasksOther, true
	}
	for _, d := range status.Details {
		if clock := strings.ReplaceAll(d.Name, "-", ":"); isClock(clock) {
			t.Times = append(t.Times, clock)
		}
		if !samePath(d.Script, filepath.Join(s.client.dir, sendScript)) || !samePath(d.Config, s.installed()) {
			t.Owner = TasksOther
			if t.Script == "" && d.Script != nil {
				t.Script = *d.Script
			}
		}
		if d.Removable == nil || !*d.Removable {
			t.Locked = true
		}
	}
	slices.Sort(t.Times)
	return t
}

func isClock(text string) bool {
	_, err := time.Parse(clockFmt, text)
	return err == nil
}

func samePath(got *string, want string) bool {
	return got != nil && strings.EqualFold(filepath.Clean(*got), filepath.Clean(want))
}

func (s *Service) outdated(t Tasks, check CheckResult) bool {
	if !check.OK {
		return false
	}
	if s.savedPrefs().TasksVersion != scriptsVersion() || missesTime(t, check) {
		return true
	}
	same := false
	err := asUserFn(func() error {
		current, err := os.ReadFile(s.snapshot())
		if err != nil {
			return err
		}
		used, err := os.ReadFile(s.installed())
		same = bytes.Equal(current, used)
		return err
	})
	return err != nil || !same
}

func missesTime(t Tasks, check CheckResult) bool {
	return slices.ContainsFunc(check.Times, func(clock string) bool { return !slices.Contains(t.Times, clock) })
}

func (s *Service) changeable(ctx context.Context, owner TaskOwner) (Tasks, error) {
	status, err := s.client.Status(ctx)
	if err != nil {
		return Tasks{}, err
	}
	t := s.describe(status)
	if t.Owner != owner {
		return t, ErrTasksOwner
	}
	if t.Locked {
		return t, ErrTasksLocked
	}
	return t, nil
}

func (s *Service) sentByOwnTasks(ctx context.Context) bool {
	status, err := s.client.Status(ctx)
	return err == nil && s.describe(status).Owner == TasksLauncher
}

func (s *Service) InstallTasks(replacing TaskOwner) (ApplyResult, error) {
	s.tasksMu.Lock()
	defer s.tasksMu.Unlock()
	r, after, err := s.installTasks(replacing)
	if after == nil {
		return r, err
	}
	if failure := s.conclude(*after, replacing != TasksNone); failure != nil {
		slog.Warn("reminders: could not settle a failed install", "err", failure)
	}
	return r, err
}

func (s *Service) installTasks(replacing TaskOwner) (ApplyResult, *TaskOwner, error) {
	if err := s.prepare(); err != nil {
		return ApplyResult{}, nil, err
	}
	s.reload()
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if !s.hasFile() {
		return ApplyResult{}, nil, ErrNoFile
	}
	ctx := context.Background()
	if _, err := s.changeable(ctx, replacing); err != nil {
		return ApplyResult{}, nil, err
	}
	return s.register(ctx, s.snapshot())
}

func (s *Service) register(ctx context.Context, config string) (ApplyResult, *TaskOwner, error) {
	if err := s.update(func(p *Prefs) { p.TasksChange = changeInstall }); err != nil {
		return ApplyResult{}, nil, err
	}
	r, err := s.client.Install(ctx, config, s.installed())
	r.Errors = orEmpty(r.Errors)
	if err == nil && r.OK && r.Tasks > 0 {
		slog.Info("reminders: installed to Windows", "tasks", r.Tasks)
		s.handOver()
		return r, nil, nil
	}
	slog.Warn("reminders: installing to Windows did not finish", "err", err, "errors", len(r.Errors))
	if err == nil && denied(r.Errors) {
		err = ErrTasksLocked
	}
	return r, s.ownerNow(ctx), err
}

func (s *Service) handOver() {
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	s.sched.Stop(heartbeatName)
	err := s.update(func(p *Prefs) {
		p.Enabled, p.TasksChange, p.TasksVersion = false, "", scriptsVersion()
	})
	if err == nil {
		return
	}
	slog.Warn("reminders: could not record the install; the next start repeats it", "err", err)
	if s.enabled() {
		s.start()
	}
}

func (s *Service) RemoveTasks(owner TaskOwner, resume bool) (RemoveResult, error) {
	s.tasksMu.Lock()
	defer s.tasksMu.Unlock()
	r, after, err := s.removeTasks(owner, resume)
	if after == nil {
		return r, err
	}
	failure := s.conclude(*after, resume)
	if err == nil && r.OK {
		return r, failure
	}
	if failure != nil {
		slog.Warn("reminders: could not settle a failed removal", "err", failure)
	}
	return r, err
}

func (s *Service) removeTasks(owner TaskOwner, resume bool) (RemoveResult, *TaskOwner, error) {
	if err := s.prepare(); err != nil {
		return RemoveResult{}, nil, err
	}
	s.reload()
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	ctx := context.Background()
	if _, err := s.changeable(ctx, owner); err != nil {
		return RemoveResult{}, nil, err
	}
	change := changeStop
	if resume {
		change = changeRemove
	}
	return s.unregister(ctx, change)
}

func (s *Service) unregister(ctx context.Context, change string) (RemoveResult, *TaskOwner, error) {
	if err := s.update(func(p *Prefs) { p.TasksChange = change }); err != nil {
		return RemoveResult{}, nil, err
	}
	r, err := s.client.Uninstall(ctx, s.installed())
	r.Errors = orEmpty(r.Errors)
	if err == nil && r.OK {
		slog.Info("reminders: removed from Windows", "tasks", r.Removed)
		none := TasksNone
		return r, &none, nil
	}
	slog.Warn("reminders: removing from Windows did not finish", "err", err, "errors", len(r.Errors))
	if err == nil && denied(r.Errors) {
		err = ErrTasksLocked
	}
	return r, s.ownerNow(ctx), err
}

func denied(problems []string) bool {
	return slices.ContainsFunc(problems, func(text string) bool { return strings.Contains(text, deniedText) })
}

func (s *Service) ownerNow(ctx context.Context) *TaskOwner {
	status, err := s.client.Status(ctx)
	if err != nil {
		slog.Warn("reminders: scheduled tasks unknown, looking again at the next start", "err", err)
		return nil
	}
	owner := s.describe(status).Owner
	return &owner
}

func (s *Service) conclude(after TaskOwner, hadTasks bool) error {
	if after == TasksNone && hadTasks && s.hasFile() {
		if err := s.SetEnabled(true); err != nil {
			return fmt.Errorf("%w: %w", ErrNotResumed, err)
		}
	}
	return s.update(func(p *Prefs) {
		p.TasksChange = ""
		if after != TasksLauncher {
			p.TasksVersion = ""
		} else if p.TasksVersion == "" {
			p.TasksVersion = versionIncomplete
		}
	})
}

func (s *Service) keepTasksCurrent() {
	s.tasksMu.Lock()
	defer s.tasksMu.Unlock()
	p := s.savedPrefs()
	if p.TasksChange == "" && p.TasksVersion == "" {
		return
	}
	if err := s.prepare(); err != nil {
		slog.Warn("reminders: scripts for the scheduled tasks are not up to date", "err", err)
		return
	}
	if p.TasksChange == "" && p.TasksVersion == scriptsVersion() {
		return
	}
	defer s.onChanged()
	after, hadTasks := s.repair(p.TasksChange)
	if after == nil {
		return
	}
	if err := s.conclude(*after, hadTasks); err != nil {
		slog.Warn("reminders: could not settle the scheduled tasks", "err", err)
	}
}

func (s *Service) repair(change string) (after *TaskOwner, hadTasks bool) {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	ctx := context.Background()
	status, err := s.client.Status(ctx)
	if err != nil {
		slog.Warn("reminders: scheduled tasks not checked at startup", "err", err)
		return nil, false
	}
	t := s.describe(status)
	unfinished := change != "" && change != changeStop
	if t.Owner == TasksOther || t.Locked || (t.Owner == TasksNone && change != changeInstall) {
		slog.Info("reminders: scheduled tasks left as they are", "owner", t.Owner, "locked", t.Locked)
		return &t.Owner, unfinished
	}
	if change == changeRemove || change == changeStop {
		_, after, _ = s.unregister(ctx, change)
		return after, change == changeRemove
	}
	check, err := s.client.Check(ctx, s.installed())
	if err != nil || !check.OK {
		slog.Warn("reminders: scheduled tasks not reinstalled, their file is not usable", "err", err, "errors", len(check.Errors))
		return &t.Owner, true
	}
	_, after, _ = s.register(ctx, s.installed())
	return after, true
}

func (s *Service) savedPrefs() Prefs {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.prefs
}

func (s *Service) update(change func(*Prefs)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := s.prefs
	change(&next)
	if err := s.store.SaveReminders(next); err != nil {
		return err
	}
	s.prefs = next
	return nil
}

func scriptsVersion() string {
	sum := sha256.New()
	for _, name := range scriptNames {
		content, _ := fs.ReadFile(module.Scripts, name)
		sum.Write(content)
	}
	return hex.EncodeToString(sum.Sum(nil))[:16]
}
