package reminders

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

const (
	PresetURL = EditorURL + "preset.json"

	presetTimeout = 20 * time.Second
	maxPresetSize = 256 << 10
)

var (
	ErrPresetDownload = errors.New("reminders: could not download the preset")
	ErrFileChanged    = errors.New("reminders: another file was applied during the download")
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
	list, err := listFor(preset, destination{})
	if err != nil {
		return CheckResult{}, fmt.Errorf("%w: not a JSON object", ErrPresetDownload)
	}
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if s.appliedFiles() != before {
		return CheckResult{}, ErrFileChanged
	}
	chosen, err := s.apply(ctx, list, stagedName, true)
	return chosen.Check, err
}

func (s *Service) appliedFiles() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.applied
}
