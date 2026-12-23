//go:build apptest

package apptest

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestKeepClipboard(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name, path, body string
		reachesWindows   bool
		clipboard        string
		reports          int
	}{
		{"write", "/wails/runtime", `{"object":1,"method":0,"args":{"text":"a\nb"}}`, false, "a\nb", 0},
		{"read", "/wails/runtime", `{"object":1,"method":1}`, false, "", 1},
		{"another call", "/wails/runtime", `{"object":0,"method":0,"args":{"args":["x"]}}`, true, "", 0},
		{"a page file", "/index.html", "", true, "", 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			s := &server{}
			got, reached := "", false
			next := http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
				body, _ := io.ReadAll(r.Body)
				got, reached = string(body), true
			})
			s.keepClipboard(next).ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, tt.path, strings.NewReader(tt.body)))
			if reached != tt.reachesWindows || (reached && got != tt.body) {
				t.Errorf("reached = %v with body %q, want %v", reached, got, tt.reachesWindows)
			}
			if s.clipboard != tt.clipboard || len(s.unexpected) != tt.reports {
				t.Errorf("clipboard = %q, reports = %v", s.clipboard, s.unexpected)
			}
		})
	}
}
