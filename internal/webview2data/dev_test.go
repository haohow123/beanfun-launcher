//go:build !production

package webview2data

import (
	"path/filepath"
	"testing"
)

func TestDevPathIsSeparateFromDefault(t *testing.T) {
	t.Setenv("AppData", t.TempDir())
	t.Setenv("HOME", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())

	got := Path()
	if got == "" {
		t.Fatal("dev build must not use the default WebView2 folder")
	}
	if filepath.Base(got) != "beanfun-launcher-dev" {
		t.Errorf("Path() = %q, want base name beanfun-launcher-dev", got)
	}
}
