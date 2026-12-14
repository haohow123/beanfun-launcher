package settings

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFile_Appearance(t *testing.T) {
	tests := []struct {
		name    string
		file    string
		save    *string
		want    string
		wantErr error
	}{
		{name: "missing file follows system", want: AppearanceSystem},
		{name: "saved dark", file: `{"appearance":"dark"}`, want: AppearanceDark},
		{name: "saved light", file: `{"appearance":"light"}`, want: AppearanceLight},
		{name: "unknown value follows system", file: `{"appearance":"sepia"}`, want: AppearanceSystem},
		{name: "save light", save: ptr(AppearanceLight), want: AppearanceLight},
		{name: "save system clears", file: `{"appearance":"dark"}`, save: ptr(AppearanceSystem), want: AppearanceSystem},
		{name: "save unknown refused", file: `{"appearance":"dark"}`, save: ptr("sepia"), want: AppearanceDark, wantErr: errBadAppearance},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "settings.json")
			if tt.file != "" {
				if err := os.WriteFile(path, []byte(tt.file), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			f := NewFile(path)
			if tt.save != nil {
				if err := f.SaveAppearance(*tt.save); !errors.Is(err, tt.wantErr) {
					t.Fatalf("SaveAppearance(%q) err = %v, want %v", *tt.save, err, tt.wantErr)
				}
			}
			if got := f.LoadAppearance(); got != tt.want {
				t.Errorf("LoadAppearance() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestFile_SaveAppearance_OtherFieldsUntouched(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.json")
	f := NewFile(path)
	if err := f.SaveGameExePath(`C:\Games\MapleStory.exe`); err != nil {
		t.Fatal(err)
	}
	if err := f.SaveAppearance(AppearanceDark); err != nil {
		t.Fatal(err)
	}
	if got := f.LoadGameExePath(); got != `C:\Games\MapleStory.exe` {
		t.Errorf("GameExePath = %q after SaveAppearance", got)
	}
}

func ptr(s string) *string { return &s }

const indexHTML = `<head><meta name="color-scheme" content="light dark" /></head>`

func TestColorSchemeMiddleware(t *testing.T) {
	tests := []struct {
		name       string
		appearance string
		path       string
		encoding   string
		method     string
		upgrade    string
		want       string
	}{
		{name: "system leaves meta", path: "/", want: `content="light dark"`},
		{name: "dark rewrites root", appearance: AppearanceDark, path: "/", want: `content="dark"`},
		{name: "light rewrites index.html", appearance: AppearanceLight, path: "/index.html", want: `content="light"`},
		{name: "other paths untouched", appearance: AppearanceDark, path: "/assets/x.html", want: `content="light dark"`},
		{name: "encoded body untouched", appearance: AppearanceDark, path: "/", encoding: "gzip", want: `content="light dark"`},
		{name: "HEAD passes through", appearance: AppearanceDark, path: "/", method: http.MethodHead, want: `content="light dark"`},
		{name: "websocket upgrade passes through", appearance: AppearanceDark, path: "/", upgrade: "websocket", want: `content="light dark"`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := NewFile(filepath.Join(t.TempDir(), "settings.json"))
			if tt.appearance != "" {
				if err := f.SaveAppearance(tt.appearance); err != nil {
					t.Fatal(err)
				}
			}
			next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				if tt.encoding != "" {
					w.Header().Set("Content-Encoding", tt.encoding)
				}
				w.Header().Set("Content-Type", "text/html")
				_, _ = io.WriteString(w, indexHTML)
			})
			method := tt.method
			if method == "" {
				method = http.MethodGet
			}
			req := httptest.NewRequest(method, tt.path, nil)
			if tt.upgrade != "" {
				req.Header.Set("Upgrade", tt.upgrade)
			}
			rec := httptest.NewRecorder()
			ColorSchemeMiddleware(f)(next).ServeHTTP(rec, req)
			body := rec.Body.String()
			if !strings.Contains(body, tt.want) {
				t.Errorf("body = %s, want it to contain %s", body, tt.want)
			}
			if rec.Header().Get("Content-Type") != "text/html" {
				t.Errorf("Content-Type not passed through: %q", rec.Header().Get("Content-Type"))
			}
		})
	}
}

// The middleware only works if the real index.html carries the exact meta it matches.
func TestIndexHTMLHasColorSchemeMeta(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("..", "..", "frontend", "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	if !colorSchemeMeta.Match(b) {
		t.Error(`frontend/index.html lacks <meta name="color-scheme" content="light dark"`)
	}
}
