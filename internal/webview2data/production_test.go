//go:build production

package webview2data

import "testing"

func TestProductionPathKeepsWailsDefault(t *testing.T) {
	if got := Path(); got != "" {
		t.Errorf("Path() = %q, want empty so Wails uses its default folder", got)
	}
}
