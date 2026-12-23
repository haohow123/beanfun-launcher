package webview2

import "testing"

func TestIsRuntimeMissing(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name string
		info map[string]any
		want bool
	}{
		{"no runtime", map[string]any{"WebView2": ""}, true},
		{"installed", map[string]any{"WebView2": "143.0.3650.96"}, false},
		{"not reported, as on macOS", map[string]any{}, false},
		{"no platform info", nil, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := IsRuntimeMissing(tt.info); got != tt.want {
				t.Errorf("IsRuntimeMissing(%v) = %v, want %v", tt.info, got, tt.want)
			}
		})
	}
}
