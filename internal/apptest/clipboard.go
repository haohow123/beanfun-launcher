//go:build apptest

package apptest

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
)

const (
	clipboardObject  = 1
	clipboardSetText = 0
)

func (s *server) keepClipboard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/wails/runtime" {
			next.ServeHTTP(w, r)
			return
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		var call struct {
			Object, Method int
			Args           struct{ Text string }
		}
		_ = json.Unmarshal(body, &call)
		if call.Object != clipboardObject {
			next.ServeHTTP(w, r)
			return
		}
		if call.Method != clipboardSetText {
			s.report("clipboard read")
			http.Error(w, "apptest: only writing to the clipboard is faked", http.StatusInternalServerError)
			return
		}
		s.mu.Lock()
		s.clipboard = call.Args.Text
		s.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, "true")
	})
}
