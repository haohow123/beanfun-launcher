package reminders

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

const (
	installedName = "installed.json"
	changeRemove  = "remove"
)

type TaskOwner string

const (
	TasksNone     TaskOwner = "none"
	TasksLauncher TaskOwner = "launcher"
	TasksOther    TaskOwner = "other"
)

type Tasks struct {
	Owner TaskOwner `json:"owner"`
	Count int       `json:"count"`
	Times []string  `json:"times"`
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
		t.Owner = TasksOther
	}
	for _, d := range status.Details {
		if clock := strings.ReplaceAll(d.Name, "-", ":"); isClock(clock) {
			t.Times = append(t.Times, clock)
		}
		if !samePath(d.Script, filepath.Join(s.client.dir, sendScript)) || !samePath(d.Config, s.installed()) {
			t.Owner = TasksOther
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

func (s *Service) tasksRecorded() bool {
	p := s.savedPrefs()
	return p.TasksVersion != "" || p.TasksChange != ""
}

func (s *Service) retireOwnTasks() {
	s.retireMu.Lock()
	defer s.retireMu.Unlock()
	if !s.tasksRecorded() {
		return
	}
	before, request := s.savedPrefs(), s.lastSwitch()
	defer s.onChanged()
	if err := s.prepare(); err != nil {
		slog.Warn("reminders: scheduled tasks not removed, scripts unavailable", "err", err)
		return
	}
	ctx := context.Background()
	status, err := s.client.Status(ctx)
	if err != nil {
		slog.Warn("reminders: scheduled tasks not checked at startup", "err", err)
		return
	}
	t := s.describe(status)
	removed := 0
	if t.Owner == TasksLauncher {
		if !s.removeOwnTasks(ctx, before.TasksChange) {
			return
		}
		removed = t.Count
	}
	if t.Owner != TasksOther {
		s.removeInstalledCopy()
	}
	takeOver := removed > 0 || (t.Owner == TasksNone && before.TasksChange != "")
	if takeOver && s.hasFile() {
		err := s.update(func(p *Prefs) { p.MidnightDone = s.now().Format(dayFmt) })
		if err == nil {
			err = s.takeOverSending(request)
		}
		if err != nil {
			slog.Warn("reminders: could not turn on after removing the scheduled tasks", "err", err)
			return
		}
	}
	if err := s.settleRetired(removed); err != nil {
		slog.Warn("reminders: could not settle the removed scheduled tasks", "err", err)
	}
}

func (s *Service) takeOverSending(request int) error {
	to, err := s.destination()
	if err != nil {
		return err
	}
	if to.channel == ChannelOff {
		to.channel = channelFor(to.discord)
	}
	return s.switchTo(to.channel, request)
}

func (s *Service) removeOwnTasks(ctx context.Context, changeBefore string) bool {
	if err := s.update(func(p *Prefs) { p.TasksChange = changeRemove }); err != nil {
		slog.Warn("reminders: scheduled tasks not removed, could not record it", "err", err)
		return false
	}
	s.fileMu.Lock()
	r, err := s.client.Uninstall(ctx, s.installed())
	s.fileMu.Unlock()
	if err == nil && r.OK {
		slog.Info("reminders: removed the launcher's scheduled tasks")
		return true
	}
	slog.Warn("reminders: removing the scheduled tasks did not finish", "err", err, "errors", len(r.Errors))
	status, err := s.client.Status(ctx)
	if err != nil {
		slog.Warn("reminders: scheduled tasks unknown, looking again at the next start", "err", err)
		return false
	}
	if !status.Installed {
		return true
	}
	if err := s.update(func(p *Prefs) { p.TasksChange = changeBefore }); err != nil {
		slog.Warn("reminders: could not record the failed removal", "err", err)
	}
	return false
}

func (s *Service) removeInstalledCopy() {
	err := asUserFn(func() error { return os.Remove(s.installed()) })
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		slog.Warn("reminders: could not remove the copy the scheduled tasks read", "err", err)
	}
}

func (s *Service) settleRetired(removed int) error {
	return s.update(func(p *Prefs) {
		p.TasksVersion, p.TasksChange = "", ""
		if removed > 0 {
			p.TasksRemoved = removed
		}
	})
}

func (s *Service) DismissTasksRemoved() error {
	s.reload()
	return s.update(func(p *Prefs) { p.TasksRemoved = 0 })
}

func (s *Service) savedPrefs() Prefs {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.prefs
}

func (s *Service) update(change func(*Prefs)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.unread != nil {
		return s.unread
	}
	next := s.prefs
	change(&next)
	if err := s.store.SaveReminders(next); err != nil {
		return err
	}
	s.prefs = next
	return nil
}
