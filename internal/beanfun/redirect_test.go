package beanfun

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestCheckRedirect(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name    string
		url     string
		hops    int
		allowed bool
	}{
		{"today's login host", "https://auth.games.gamania.com/checkin_step2.aspx?skey=K", 1, true},
		{"login host until December 2026", "https://tw.newlogin.beanfun.com/checkin_step2.aspx", 1, true},
		{"another Gamania host", "https://new.login.gamania.com/", 1, true},
		{"the domain itself, upper case", "https://BEANFUN.com/", 1, true},
		{"not encrypted", "http://tw.beanfun.com/", 1, false},
		{"another company", "https://example.com/?skey=K", 1, false},
		{"name that only ends the same", "https://evilbeanfun.com/", 1, false},
		{"Gamania name in front", "https://tw.beanfun.com.example.com/", 1, false},
		{"Gamania name as the user", "https://tw.beanfun.com@localhost/", 1, false},
		{"lookalike letter that lower-cases to i", "https://gaman\u0130a.com/", 1, false},
		{"address with a Gamania name as its zone", "https://[2001:db8::1%25.beanfun.com]/", 1, false},
		{"too many hops", "https://tw.beanfun.com/", maxRedirects, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req, err := http.NewRequest(http.MethodGet, tt.url, nil)
			if err != nil {
				t.Fatal(err)
			}
			err = DefaultEndpoints().checkRedirect(req, make([]*http.Request, tt.hops))
			if (err == nil) != tt.allowed {
				t.Errorf("checkRedirect(%s) = %v, want allowed %v", tt.url, err, tt.allowed)
			}
		})
	}
}

func TestRedirectOutsideGamania_NeverReachesTheOtherServer(t *testing.T) {
	t.Parallel()
	var reached atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { reached.Add(1) }))
	t.Cleanup(other.Close)
	mux := http.NewServeMux()
	mux.HandleFunc("/beanfun_block/bflogin/default.aspx", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, other.URL+"/steal?skey=SECRET_KEY_1234", http.StatusTemporaryRedirect)
	})
	c, _ := newTestClient(t, mux)

	_, err := c.getSessionKey(context.Background())

	if err == nil || !strings.Contains(err.Error(), "redirect outside Gamania refused: "+other.URL) {
		t.Errorf("getSessionKey() error = %v, want the refused host named", err)
	}
	if err != nil && strings.Contains(err.Error(), "SECRET_KEY_1234") {
		t.Errorf("session key in the error: %v", err)
	}
	if n := reached.Load(); n != 0 {
		t.Errorf("the other server got %d requests, want 0", n)
	}
}
