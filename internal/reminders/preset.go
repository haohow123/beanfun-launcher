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

var ErrPresetDownload = errors.New("reminders: could not download the preset")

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
