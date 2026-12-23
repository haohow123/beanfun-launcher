package reminders

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/haohow123/beanfun-launcher/internal/localpath"
)

const (
	defaultListName = "default.json"
	customListName  = "custom.json"

	updateHeartbeatName = "reminder-list"
	updateEvery         = 6 * time.Hour
	updatedFmt          = dayFmt + " " + clockFmt
)

var (
	ErrListChanged = errors.New("reminders: another list was chosen during the download")
	ErrListRefused = errors.New("reminders: the scripts refuse the new default list")
)

type ListKind string

const (
	ListUnset   ListKind = ""
	ListNone    ListKind = "none"
	ListDefault ListKind = "default"
	ListCustom  ListKind = "custom"
)

func (s *Service) listPath(kind ListKind) string {
	switch kind {
	case ListDefault:
		return filepath.Join(s.client.dir, defaultListName)
	case ListCustom:
		return filepath.Join(s.client.dir, customListName)
	default:
		return s.snapshot()
	}
}

func isFile(path string) bool {
	fi, err := os.Stat(path)
	return err == nil && fi.Mode().IsRegular()
}

func removeAsUser(path string) error {
	err := asUserFn(func() error { return os.Remove(path) })
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("reminders: remove a list: %w", err)
	}
	return nil
}

func (s *Service) usesDefault() bool {
	return s.savedPrefs().List == ListDefault
}

func (s *Service) today() string {
	return s.now().Format(dayFmt)
}

func (s *Service) lastChoice() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.choices
}

func (s *Service) readTimesAgain() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.timesDay = ""
}

func (s *Service) setRefused(problems []string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.refused = problems
}

func (s *Service) recordList(to ListKind, change func(*Prefs)) error {
	isUpdate := to == ListDefault && s.usesDefault()
	err := s.update(func(p *Prefs) {
		p.List = to
		if !isUpdate && p.Channel != ChannelOff {
			p.MidnightDone = s.today()
		}
		change(p)
	})
	if err != nil || isUpdate {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.choices++
	s.refused, s.updateErr, s.timesDay = nil, nil, ""
	if s.endUpdate != nil {
		s.endUpdate()
	}
	return nil
}

func (s *Service) useList(kind ListKind, list []byte, change func(*Prefs)) error {
	path := s.listPath(kind)
	before, readErr := readAsUser(path)
	if err := writeIfChanged(path, list); err != nil {
		return err
	}
	if err := s.recordList(kind, change); err != nil {
		if readErr != nil {
			return errors.Join(err, removeAsUser(path))
		}
		return errors.Join(err, writeIfChanged(path, before))
	}
	return s.buildSnapshot()
}

func (s *Service) checkList(ctx context.Context, list []byte) (CheckResult, error) {
	defer s.removeStaged()
	if err := s.stage(list); err != nil {
		return CheckResult{}.withLists(), err
	}
	check, err := s.client.Check(ctx, s.staged())
	return check.withLists(), err
}

func (s *Service) Choose(path string) (Chosen, error) {
	if err := localpath.Check(path); err != nil {
		return Chosen{}, err
	}
	path = filepath.Clean(path)
	if err := localpath.RejectLink(path); err != nil {
		return Chosen{}, err
	}
	if err := s.prepare(); err != nil {
		return Chosen{}, err
	}
	s.reload()
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	list, err := readAsUser(path)
	if err != nil {
		return Chosen{}, fmt.Errorf("%w: %w", ErrFileUnreadable, err)
	}
	check, err := s.checkList(context.Background(), list)
	if err != nil {
		return Chosen{Check: check}, err
	}
	if !check.OK {
		s.setRefused(check.Errors)
		return Chosen{Check: check}, nil
	}
	content, err := listFor(list, destination{})
	if err != nil {
		return Chosen{}, err
	}
	taken, err := s.takeWebhook(list)
	if err != nil {
		return Chosen{}, err
	}
	err = s.useList(ListCustom, content, func(p *Prefs) {
		p.FileName, p.ChosenOn = filepath.Base(path), s.today()
	})
	if err != nil {
		return Chosen{WebhookTaken: taken}, err
	}
	s.startIfWanted(s.now())
	return Chosen{Check: check, WebhookTaken: taken}, nil
}

func (s *Service) takeWebhook(list []byte) (bool, error) {
	saved, _, err := s.savedDiscord()
	if err != nil {
		return false, err
	}
	offered, err := discordIn(list)
	if err != nil || saved.Webhook != "" || offered.Webhook == "" {
		return false, err
	}
	err = s.saveDiscord(Discord{Webhook: offered.Webhook, Role: cmp.Or(offered.Role, saved.Role)})
	return err == nil, err
}

func (s *Service) UseCustomList() error {
	s.reload()
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if !isFile(s.listPath(ListCustom)) {
		return ErrNoFile
	}
	return s.useSaved(ListCustom)
}

func (s *Service) useSaved(kind ListKind) error {
	if err := s.recordList(kind, func(*Prefs) {}); err != nil {
		return err
	}
	if err := s.buildSnapshot(); err != nil {
		return err
	}
	s.startIfWanted(s.now())
	return nil
}

func (s *Service) UseDefaultList() error {
	if err := s.prepare(); err != nil {
		return err
	}
	s.reload()
	s.setRefused(nil)
	choice, from := s.lastChoice(), s.savedPrefs().List
	if from != ListDefault && from != ListCustom {
		agreed, err := s.agreeToDownload()
		if err != nil {
			return err
		}
		choice = agreed
	}
	err := s.updateDefault(context.Background(), choice)
	if err != nil && from == ListCustom {
		err = s.fallBackToSavedDefault(choice, err)
	}
	if from != ListDefault && s.usesDefault() {
		s.keepDefaultUpdated()
		s.startIfWanted(s.now())
	}
	return err
}

func (s *Service) agreeToDownload() (int, error) {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	err := s.recordList(ListDefault, func(p *Prefs) { p.CardHidden = false })
	return s.lastChoice(), err
}

func (s *Service) fallBackToSavedDefault(choice int, cause error) error {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if choice != s.lastChoice() || !isFile(s.listPath(ListDefault)) {
		return cause
	}
	if err := s.useSaved(ListDefault); err != nil {
		return err
	}
	s.setUpdateError(cause)
	return nil
}

func (s *Service) setUpdateError(err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.updateErr = err
}

func (s *Service) StopDefaultList() error {
	s.reload()
	if !s.usesDefault() {
		return nil
	}
	s.stop()
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	next := ListNone
	if isFile(s.listPath(ListCustom)) {
		next = ListCustom
	}
	err := s.recordList(next, func(p *Prefs) {
		p.UpdatedAt = ""
		p.CardHidden = p.CardHidden || next == ListNone
	})
	if err == nil {
		err = errors.Join(s.buildSnapshot(), removeAsUser(s.listPath(ListDefault)))
	}
	s.startIfWanted(s.now())
	return err
}

func (s *Service) updateDefault(ctx context.Context, choice int) error {
	s.updateMu.Lock()
	defer s.updateMu.Unlock()
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	s.mu.Lock()
	s.endUpdate = cancel
	s.mu.Unlock()
	err := s.downloadDefault(ctx, choice)
	s.mu.Lock()
	s.endUpdate = nil
	s.triedAt = s.now().Round(0)
	if !errors.Is(err, ErrListChanged) {
		s.updateErr = err
	}
	s.mu.Unlock()
	if err != nil {
		slog.Warn("reminders: default list not updated", "err", err)
	}
	s.onChanged()
	return err
}

func (s *Service) downloadDefault(ctx context.Context, choice int) error {
	if err := s.prepare(); err != nil {
		return err
	}
	if choice != s.lastChoice() {
		return ErrListChanged
	}
	body, err := s.preset(ctx)
	if choice != s.lastChoice() {
		return ErrListChanged
	}
	if err != nil {
		return err
	}
	list, err := listFor(body, destination{})
	if err != nil {
		return fmt.Errorf("%w: not a JSON object", ErrPresetDownload)
	}
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if choice != s.lastChoice() {
		return ErrListChanged
	}
	saved, err := readAsUser(s.listPath(ListDefault))
	isNew := err != nil || !bytes.Equal(saved, list)
	if isNew {
		check, err := s.checkList(ctx, list)
		if err != nil {
			return err
		}
		if !check.OK {
			return ErrListRefused
		}
		if choice != s.lastChoice() {
			return ErrListChanged
		}
	}
	err = s.useList(ListDefault, list, func(p *Prefs) { p.UpdatedAt = s.now().Format(updatedFmt) })
	if err == nil && isNew {
		s.readTimesAgain()
	}
	return err
}

func (s *Service) keepDefaultUpdated() {
	s.sched.Heartbeat(updateHeartbeatName, time.Minute, func(ctx context.Context) time.Duration {
		choice := s.lastChoice()
		if !s.usesDefault() {
			return 0
		}
		if s.updateDue() {
			_ = s.updateDefault(ctx, choice)
		}
		return untilNextMinute(s.now())
	})
}

func (s *Service) updateDue() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	since := s.now().Round(0).Sub(s.triedAt)
	return since < 0 || since >= updateEvery
}

func (s *Service) adoptOldList() error {
	p := s.savedPrefs()
	hasFile := isFile(s.snapshot())
	if p.List != ListUnset || (!hasFile && !p.Preset && p.FileName == "") {
		return nil
	}
	kind := ListCustom
	if p.Preset {
		kind = ListDefault
	}
	if hasFile {
		content, err := readAsUser(s.snapshot())
		if err != nil {
			return fmt.Errorf("reminders: read the list: %w", err)
		}
		list, err := listFor(content, destination{})
		if err != nil {
			return err
		}
		if err := writeIfChanged(s.listPath(kind), list); err != nil {
			return err
		}
	}
	return s.update(func(p *Prefs) {
		p.List, p.Preset = kind, false
		if kind == ListDefault {
			p.UpdatedAt, p.FileName, p.ChosenOn = p.ChosenOn, "", ""
		}
	})
}
