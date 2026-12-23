package reminders

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const samplePreset = `{"remind":["20:00"],"items":[{"name":"new"}],"events":[]}`

func TestPresetURL(t *testing.T) {
	if want := "https://haohow123.github.io/windows-discord-reminders/preset.json"; PresetURL != want {
		t.Fatalf("PresetURL = %q, want the listed endpoint %q", PresetURL, want)
	}
}

func TestDownloadPreset(t *testing.T) {
	followed := false
	mux := http.NewServeMux()
	mux.HandleFunc("/ok", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(samplePreset)) })
	mux.HandleFunc("/moved", func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, "/elsewhere", http.StatusFound) })
	mux.HandleFunc("/elsewhere", func(w http.ResponseWriter, _ *http.Request) {
		followed = true
		_, _ = w.Write([]byte(samplePreset))
	})
	mux.HandleFunc("/limit", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(strings.Repeat(" ", maxPresetSize)))
	})
	mux.HandleFunc("/huge", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(strings.Repeat(" ", maxPresetSize+1)))
	})
	server := httptest.NewServer(mux)
	defer server.Close()

	tests := []struct {
		path string
		ok   bool
	}{{"/ok", true}, {"/limit", true}, {"/missing", false}, {"/moved", false}, {"/huge", false}}
	for _, tc := range tests {
		t.Run(tc.path, func(t *testing.T) {
			body, err := downloadPreset(t.Context(), server.URL+tc.path)
			if tc.ok && (err != nil || len(body) == 0) {
				t.Fatalf("downloadPreset = %d bytes, %v; want the body", len(body), err)
			}
			if !tc.ok && !errors.Is(err, ErrPresetDownload) {
				t.Fatalf("downloadPreset = %v, want ErrPresetDownload", err)
			}
		})
	}
	if followed {
		t.Error("a redirect was followed")
	}
	server.Close()
	if _, err := downloadPreset(t.Context(), server.URL+"/ok"); !errors.Is(err, ErrPresetDownload) {
		t.Errorf("unreachable server: %v, want ErrPresetDownload", err)
	}
}

func TestService_RemovesDownloadsLeftByACrash(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	left := []string{stagedName, stagedName + "-123.tmp", discordName + "-123.tmp", snapshotName + ".tmp"}
	for _, name := range left {
		if err := os.WriteFile(filepath.Join(w.svc.client.dir, name), []byte("{}"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := w.svc.Overview(); err != nil {
		t.Fatal(err)
	}
	for _, name := range left {
		if _, err := os.Stat(filepath.Join(w.svc.client.dir, name)); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%s is still there: %v", name, err)
		}
	}
	if !w.svc.hasFile() {
		t.Error("the file in use was removed")
	}
}
