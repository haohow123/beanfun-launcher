package settings

import (
	"net/http"
	"net/http/httptest"
	"regexp"
	"strconv"
)

var colorSchemeMeta = regexp.MustCompile(`(<meta name="color-scheme" content=")light dark(")`)

// ColorSchemeMiddleware rewrites index.html's color-scheme meta to the saved
// appearance before the page parses, so a pinned theme never flashes the system one.
func ColorSchemeMiddleware(f *File) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodGet || r.Header.Get("Upgrade") != "" || (r.URL.Path != "/" && r.URL.Path != "/index.html") {
				next.ServeHTTP(w, r)
				return
			}
			a := f.LoadAppearance()
			if a == AppearanceSystem {
				next.ServeHTTP(w, r)
				return
			}
			rec := httptest.NewRecorder()
			next.ServeHTTP(rec, r)
			body := rec.Body.Bytes()
			if rec.Header().Get("Content-Encoding") == "" {
				body = colorSchemeMeta.ReplaceAll(body, []byte("${1}"+a+"${2}"))
			}
			for k, v := range rec.Header() {
				w.Header()[k] = v
			}
			w.Header().Set("Content-Length", strconv.Itoa(len(body)))
			w.WriteHeader(rec.Code)
			_, _ = w.Write(body)
		})
	}
}
