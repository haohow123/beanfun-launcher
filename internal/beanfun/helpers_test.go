package beanfun

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
)

const sampleQRBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="

func stubEndpoints(t *testing.T, srv *httptest.Server) Endpoints {
	t.Helper()
	base, err := url.Parse(srv.URL + "/")
	if err != nil {
		t.Fatalf("parse srv URL: %v", err)
	}
	return Endpoints{LoginBase: base, PortalBase: base, NewloginBase: base}
}

func newTestClient(t *testing.T, mux *http.ServeMux) (*BeanfunClient, *httptest.Server) {
	t.Helper()
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	c, err := NewBeanfunClientWithEndpoints(stubEndpoints(t, srv))
	if err != nil {
		t.Fatal(err)
	}
	return c, srv
}

func writeHTML(w http.ResponseWriter, body string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = fmt.Fprint(w, body)
}

func writeJSON(w http.ResponseWriter, body string) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = fmt.Fprint(w, body)
}

func happyIndexBody(token string) string {
	return `<html><body><input name="__RequestVerificationToken" type="hidden" value="` + token + `" /></body></html>`
}

func happyInitBody(deeplink string) string {
	b, _ := json.Marshal(map[string]any{
		"Result": 0,
		"ResultData": map[string]any{
			"QRImage":  sampleQRBase64,
			"DeepLink": deeplink,
		},
	})
	return string(b)
}

func happySendLoginBody() string {
	return `<html><body>
<form action="https://tw.beanfun.com/beanfun_block/bflogin/return.aspx" method="post">
  <input type="hidden" name="SessionKey" value="SKEY_INNER_123" />
  <input type="hidden" name="AuthKey" value="AUTH_INNER_456" />
  <input type="hidden" name="ServiceCode" value="" />
  <input type="hidden" name="ServiceRegion" value="" />
  <input type="hidden" name="ServiceAccountSN" value="0" />
  <input type="submit" name="btn_submit" value="Submit" />
</form>
</body></html>`
}

func pollResponseBody(msg string) string {
	b, _ := json.Marshal(map[string]any{
		"ResultMessage": msg,
		"ResultData":    map[string]any{},
	})
	return string(b)
}

func captureLogs(t *testing.T) *bytes.Buffer {
	t.Helper()
	buf := &bytes.Buffer{}
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })
	return buf
}

func addTestLogin(t *testing.T, s *LoginService, c *BeanfunClient, mainID string) {
	t.Helper()
	t.Cleanup(s.mgr.StopAll)
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.installLoginLocked(c, &Session{}, mainID, "") {
		t.Fatalf("installLoginLocked refused login with mainID %q", mainID)
	}
}
