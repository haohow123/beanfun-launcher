package reminders

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
)

const discordName = "discord.json"

var (
	ErrNoWebhook  = errors.New("reminders: no webhook set")
	ErrListFormat = errors.New("reminders: could not parse the list")
	errBadChannel = errors.New("reminders: unknown channel")
)

type Discord struct {
	Webhook string `json:"webhook"`
	Role    string `json:"role"`
}

type destination struct {
	channel Channel
	discord Discord
}

func (d destination) sends() bool {
	return d.channel == ChannelWindows || d.usesWebhook()
}

func (d destination) usesWebhook() bool {
	return d.channel == ChannelDiscord && d.discord.Webhook != ""
}

func isDestination(field string) bool {
	return strings.EqualFold(field, "webhook") || strings.EqualFold(field, "role")
}

func parseFields(content []byte) (map[string]json.RawMessage, bool) {
	var fields map[string]json.RawMessage
	err := json.Unmarshal(bytes.TrimPrefix(content, []byte("\ufeff")), &fields)
	return fields, err == nil && fields != nil
}

func listFor(list []byte, to destination) ([]byte, error) {
	fields, ok := parseFields(list)
	if !ok {
		return nil, ErrListFormat
	}
	config := map[string]any{}
	for field, value := range fields {
		if !isDestination(field) {
			config[field] = value
		}
	}
	if to.usesWebhook() {
		config["webhook"] = to.discord.Webhook
		if to.discord.Role != "" {
			config["role"] = to.discord.Role
		}
	}
	return json.Marshal(config)
}

func discordIn(list []byte) (Discord, error) {
	fields, ok := parseFields(list)
	if !ok {
		return Discord{}, ErrListFormat
	}
	var d Discord
	for field, value := range fields {
		var text string
		if json.Unmarshal(value, &text) != nil {
			continue
		}
		if strings.EqualFold(field, "webhook") {
			d.Webhook = text
		}
		if strings.EqualFold(field, "role") {
			d.Role = text
		}
	}
	return d, nil
}

func (s *Service) discordPath() string {
	return filepath.Join(s.client.dir, discordName)
}

func readAsUser(path string) (content []byte, err error) {
	err = asUserFn(func() error {
		content, err = os.ReadFile(path)
		return err
	})
	return content, err
}

func writeIfChanged(path string, content []byte) error {
	err := asUserFn(func() error {
		if have, err := os.ReadFile(path); err == nil && bytes.Equal(have, content) {
			return nil
		}
		return replaceFile(path, content)
	})
	if err != nil {
		return fmt.Errorf("reminders: write scripts: %w", err)
	}
	return nil
}

func (s *Service) savedDiscord() (d Discord, found bool, err error) {
	content, err := readAsUser(s.discordPath())
	if errors.Is(err, fs.ErrNotExist) {
		return Discord{}, false, nil
	}
	if err != nil {
		return Discord{}, false, fmt.Errorf("reminders: read the Discord settings: %w", err)
	}
	if json.Unmarshal(content, &d) != nil {
		slog.Warn("reminders: discord.json is not valid JSON, taken as not saved")
		return Discord{}, false, nil
	}
	return d, true, nil
}

func (s *Service) saveDiscord(d Discord) error {
	content, err := json.Marshal(d)
	if err != nil {
		return err
	}
	return writeIfChanged(s.discordPath(), content)
}

func (s *Service) destination() (destination, error) {
	d, _, err := s.savedDiscord()
	return destination{s.savedPrefs().Channel, d}, err
}

func (s *Service) listInUse() ([]byte, error) {
	list, err := readAsUser(s.listPath(s.savedPrefs().List))
	if errors.Is(err, fs.ErrNotExist) {
		return readAsUser(s.snapshot())
	}
	return list, err
}

func (s *Service) pointSnapshotAt(to destination) error {
	if s.savedPrefs().List == ListNone {
		return removeAsUser(s.snapshot())
	}
	list, err := s.listInUse()
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("reminders: read the list: %w", err)
	}
	config, err := listFor(list, to)
	if err != nil {
		return err
	}
	return writeIfChanged(s.snapshot(), config)
}

func (s *Service) alignSnapshot() error {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	return s.buildSnapshot()
}

func (s *Service) buildSnapshot() error {
	to, err := s.destination()
	if err != nil && to.channel == ChannelDiscord {
		return err
	}
	return s.pointSnapshotAt(to)
}

func (s *Service) adoptOldSettings() error {
	if s.client.dir == "" {
		return errNoDir
	}
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	d, found, err := s.savedDiscord()
	if err != nil {
		return err
	}
	if !found {
		list, err := readAsUser(s.snapshot())
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("reminders: read the list: %w", err)
		}
		if err == nil {
			if d, err = discordIn(list); err != nil {
				return err
			}
		}
		if d != (Discord{}) {
			if err := s.saveDiscord(d); err != nil {
				return err
			}
		}
	}
	if !s.savedPrefs().Enabled {
		return nil
	}
	return s.update(func(p *Prefs) {
		p.Enabled = false
		if p.Channel == ChannelOff {
			p.Channel = channelFor(d)
		}
	})
}

func channelFor(d Discord) Channel {
	if d.Webhook != "" {
		return ChannelDiscord
	}
	return ChannelWindows
}

func (s *Service) SetChannel(to Channel) error {
	if to != ChannelOff && to != ChannelWindows && to != ChannelDiscord {
		return errBadChannel
	}
	s.mu.Lock()
	s.switches++
	request := s.switches
	s.mu.Unlock()
	s.reload()
	return s.switchTo(to, request)
}

func (s *Service) switchTo(to Channel, request int) error {
	if to == ChannelOff {
		return s.turnOff(request)
	}
	if err := s.prepare(); err != nil {
		return err
	}
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if !s.hasFile() {
		return ErrNoFile
	}
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	if request != s.lastSwitch() {
		return nil
	}
	from, err := s.destination()
	if err != nil {
		return err
	}
	return s.redirect(from, destination{to, from.discord})
}

func (s *Service) turnOff(request int) error {
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	if request != s.lastSwitch() {
		return nil
	}
	if err := s.update(func(p *Prefs) { p.Enabled, p.Channel = false, ChannelOff }); err != nil {
		return err
	}
	s.stop()
	s.spawn(func() {
		if err := s.alignSnapshot(); err != nil {
			slog.Warn("reminders: could not take the webhook out of the list in use", "err", err)
		}
	})
	return nil
}

func (s *Service) redirect(from, to destination) error {
	s.stop()
	err := s.writeDestination(to)
	if err == nil {
		err = s.update(func(p *Prefs) {
			p.Enabled, p.Channel = false, to.channel
			if from != to {
				p.MidnightDone = s.now().Format(dayFmt)
			}
		})
	}
	if err != nil {
		if undo := s.writeDestination(from); undo != nil {
			return errors.Join(err, undo)
		}
		to = from
	}
	if to.sends() {
		s.start(s.now())
	}
	return err
}

func (s *Service) writeDestination(to destination) error {
	if err := s.saveDiscord(to.discord); err != nil {
		return err
	}
	return s.pointSnapshotAt(to)
}

func (s *Service) Discord() (Discord, error) {
	d, _, err := s.savedDiscord()
	return d, err
}

func (s *Service) SaveDiscord(webhook, role string) ([]string, error) {
	d := Discord{Webhook: strings.TrimSpace(webhook), Role: strings.TrimSpace(role)}
	if err := s.prepare(); err != nil {
		return nil, err
	}
	s.reload()
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	problems, err := s.checkDiscord(d)
	if err != nil || len(problems) > 0 {
		return problems, err
	}
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	from, err := s.destination()
	if err != nil {
		slog.Warn("reminders: replacing unreadable Discord settings", "err", err)
	}
	if from.channel != ChannelDiscord {
		return []string{}, s.saveDiscord(d)
	}
	return []string{}, s.redirect(from, destination{ChannelDiscord, d})
}

func (s *Service) checkDiscord(d Discord) ([]string, error) {
	config := map[string]any{"items": []string{}}
	if d.Webhook != "" {
		config["webhook"] = d.Webhook
	}
	if d.Role != "" {
		config["role"] = d.Role
	}
	content, err := json.Marshal(config)
	if err != nil {
		return nil, err
	}
	check, err := s.checkList(context.Background(), content)
	return check.Errors, err
}
