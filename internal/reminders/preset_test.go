package reminders

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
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

func TestWithDestinationOf(t *testing.T) {
	tests := []struct {
		name, preset, current, want string
		err                         error
	}{
		{"nothing in use", samplePreset, "", samplePreset, nil},
		{"keeps webhook and role only", samplePreset, `{"webhook":"mine","role":"1","remind":["09:00"],"items":[{"name":"old"}],"events":[{"name":"old"}]}`,
			`{"webhook":"mine","role":"1","remind":["20:00"],"items":[{"name":"new"}],"events":[]}`, nil},
		{"no webhook in use", samplePreset, `{"items":[]}`, samplePreset, nil},
		{"any case and a byte order mark", samplePreset, "\ufeff" + `{"Webhook":"mine","items":[]}`,
			`{"Webhook":"mine","remind":["20:00"],"items":[{"name":"new"}],"events":[]}`, nil},
		{"never takes a destination from the download", `{"webhook":"theirs","Role":"9","items":[]}`, `{"items":[]}`, `{"items":[]}`, nil},
		{"own webhook wins", `{"WEBHOOK":"theirs","items":[]}`, `{"webhook":"mine"}`, `{"webhook":"mine","items":[]}`, nil},
		{"download is not JSON", `<html>`, "", "", ErrPresetDownload},
		{"download is null", `null`, "", "", ErrPresetDownload},
		{"file in use is broken", samplePreset, `{"webhook":`, "", ErrKeepWebhook},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var current []byte
			if tc.current != "" {
				current = []byte(tc.current)
			}
			got, err := withDestinationOf([]byte(tc.preset), current)
			if !errors.Is(err, tc.err) {
				t.Fatalf("err = %v, want %v", err, tc.err)
			}
			if tc.err != nil {
				return
			}
			var gotValue, wantValue any
			if json.Unmarshal(got, &gotValue) != nil || json.Unmarshal([]byte(tc.want), &wantValue) != nil {
				t.Fatalf("not JSON: %s", got)
			}
			if !reflect.DeepEqual(gotValue, wantValue) {
				t.Fatalf("got %s, want %s", got, tc.want)
			}
		})
	}
}

func presetWorld(t *testing.T) (*world, *string) {
	t.Helper()
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.svc.preset = func(context.Context) ([]byte, error) { return []byte(samplePreset), nil }
	applied := new(string)
	w.svc.client.run = func(ctx context.Context, exe string, args ...string) (deelevate.Result, error) {
		if slices.Contains(args, "-NoTasks") {
			content, err := os.ReadFile(argAfter(args, "-ConfigPath"))
			if err != nil {
				return deelevate.Result{}, err
			}
			*applied = string(content)
		}
		return w.run(ctx, exe, args...)
	}
	return w, applied
}

func (w *world) wantNoDownload(t *testing.T) {
	t.Helper()
	if _, err := os.Stat(filepath.Join(w.svc.client.dir, presetName)); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the downloaded copy is still there: %v", err)
	}
}

func TestService_UsePreset(t *testing.T) {
	w, applied := presetWorld(t)
	if err := os.WriteFile(w.svc.snapshot(), []byte(`{"webhook":"mine","items":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	check, err := w.svc.UsePreset()
	if err != nil || !check.OK {
		t.Fatalf("UsePreset = %+v, %v", check, err)
	}
	if !strings.Contains(*applied, `"mine"`) || !strings.Contains(*applied, `"new"`) {
		t.Errorf("applied %s, want the preset with the webhook in use", *applied)
	}
	state := w.svc.State()
	if !state.Preset || state.ChosenOn != "2026-12-22" || state.Enabled || !w.store.prefs.Preset {
		t.Errorf("State = %+v, want the preset recorded and reminders still off", state)
	}
	w.wantNoDownload(t)

	if _, err := w.svc.Choose(chosenFile(t)); err != nil {
		t.Fatal(err)
	}
	if w.svc.State().Preset {
		t.Error("still marked as the preset after choosing a file")
	}
}

func TestService_UsePresetFailuresKeepTheFile(t *testing.T) {
	const mine = `{"webhook":"mine","items":[]}`
	offline := errors.New("offline")
	tests := []struct {
		name, snapshot string
		arrange        func(*world)
		err            error
	}{
		{"offline", mine, func(w *world) {
			w.svc.preset = func(context.Context) ([]byte, error) { return nil, offline }
		}, offline},
		{"refused by the scripts", mine, func(w *world) { w.refuse = true }, nil},
		{"file in use is broken", `{"webhook":`, func(*world) {}, ErrKeepWebhook},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			w, _ := presetWorld(t)
			if err := os.WriteFile(w.svc.snapshot(), []byte(tc.snapshot), 0o600); err != nil {
				t.Fatal(err)
			}
			tc.arrange(w)
			check, err := w.svc.UsePreset()
			if !errors.Is(err, tc.err) || check.OK {
				t.Fatalf("UsePreset = %+v, %v; want %v", check, err, tc.err)
			}
			if tc.err == nil && len(check.Errors) == 0 {
				t.Error("no reason given")
			}
			got, err := os.ReadFile(w.svc.snapshot())
			if err != nil || string(got) != tc.snapshot || w.svc.State().Preset {
				t.Errorf("file in use = %s, %v; want it unchanged", got, err)
			}
			w.wantNoDownload(t)
		})
	}
}

func TestService_UsePresetYieldsToANewerFile(t *testing.T) {
	w, applied := presetWorld(t)
	file := chosenFile(t)
	w.svc.preset = func(context.Context) ([]byte, error) {
		if _, err := w.svc.Choose(file); err != nil {
			t.Error(err)
		}
		*applied = ""
		return []byte(samplePreset), nil
	}
	if _, err := w.svc.UsePreset(); !errors.Is(err, ErrFileChanged) {
		t.Fatalf("UsePreset = %v, want ErrFileChanged", err)
	}
	if *applied != "" || w.svc.State().Preset {
		t.Error("the download replaced a file chosen after it started")
	}
}

func TestService_AppliedFileCountsEvenWhenTheCheckFails(t *testing.T) {
	w, _ := presetWorld(t)
	w.checkErr = errors.New("timeout")
	check, err := w.svc.UsePreset()
	if err != nil || !check.OK || !w.svc.State().Preset {
		t.Fatalf("UsePreset = %+v, %v; want the applied list reported as applied", check, err)
	}
}

func TestService_RemovesDownloadsLeftByACrash(t *testing.T) {
	w, _ := presetWorld(t)
	left := []string{presetName, presetName + "-123.tmp"}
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
