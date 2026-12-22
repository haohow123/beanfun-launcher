package reminders

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	PresetURL = EditorURL + "preset.json"

	presetName    = "preset.json"
	presetTimeout = 20 * time.Second
	maxPresetSize = 256 << 10
)

var (
	ErrPresetDownload = errors.New("reminders: could not download the preset")
	ErrFileChanged    = errors.New("reminders: another file was applied during the download")
	ErrKeepWebhook    = errors.New("reminders: could not read the webhook in use")
)

func downloadPreset(ctx context.Context, url string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, presetTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrPresetDownload, err)
	}
	client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrPresetDownload, err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%w: status %d", ErrPresetDownload, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxPresetSize+1))
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrPresetDownload, err)
	}
	if len(body) > maxPresetSize {
		return nil, fmt.Errorf("%w: more than %d bytes", ErrPresetDownload, maxPresetSize)
	}
	return body, nil
}

func isDestination(field string) bool {
	return strings.EqualFold(field, "webhook") || strings.EqualFold(field, "role")
}

func parseFields(content []byte) (map[string]json.RawMessage, bool) {
	var fields map[string]json.RawMessage
	err := json.Unmarshal(bytes.TrimPrefix(content, []byte("\ufeff")), &fields)
	return fields, err == nil && fields != nil
}

func withDestinationOf(preset, current []byte) ([]byte, error) {
	merged, ok := parseFields(preset)
	if !ok {
		return nil, fmt.Errorf("%w: not a JSON object", ErrPresetDownload)
	}
	for field := range merged {
		if isDestination(field) {
			delete(merged, field)
		}
	}
	if current != nil {
		own, ok := parseFields(current)
		if !ok {
			return nil, ErrKeepWebhook
		}
		for field, value := range own {
			if isDestination(field) {
				merged[field] = value
			}
		}
	}
	return json.Marshal(merged)
}

func (s *Service) UsePreset() (CheckResult, error) {
	if err := s.prepare(); err != nil {
		return CheckResult{}, err
	}
	s.reload()
	ctx := context.Background()
	before := s.appliedFiles()
	preset, err := s.preset(ctx)
	if err != nil {
		return CheckResult{}, err
	}
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if s.appliedFiles() != before {
		return CheckResult{}, ErrFileChanged
	}
	defer s.removeDownloads()
	path := filepath.Join(s.client.dir, presetName)
	if err := s.writePreset(path, preset); err != nil {
		return CheckResult{}, err
	}
	return s.apply(ctx, path, true)
}

func (s *Service) appliedFiles() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.applied
}

func (s *Service) removeDownloads() {
	err := asUserFn(func() error {
		var failures []error
		for _, pattern := range []string{presetName, presetName + "-*.tmp"} {
			paths, err := filepath.Glob(filepath.Join(s.client.dir, pattern))
			failures = append(failures, err)
			for _, path := range paths {
				failures = append(failures, os.Remove(path))
			}
		}
		return errors.Join(failures...)
	})
	if err != nil {
		slog.Warn("reminders: could not remove a downloaded list", "err", err)
	}
}

func (s *Service) writePreset(path string, preset []byte) error {
	return asUserFn(func() error {
		current, err := os.ReadFile(s.snapshot())
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return ErrKeepWebhook
		}
		merged, err := withDestinationOf(preset, current)
		if err != nil {
			return err
		}
		if err := replaceFile(path, merged); err != nil {
			return fmt.Errorf("reminders: write scripts: %w", err)
		}
		return nil
	})
}
