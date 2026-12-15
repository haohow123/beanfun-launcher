package beanfun

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/haohow123/beanfun-launcher/internal/bgtask"
)

// fullInitMux stubs the 3 routes needed for a complete StartQRLogin:
// portal default.aspx → redirects to a URL carrying pSKey, plus the
// two login.beanfun.com endpoints.
func fullInitMux() *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("/beanfun_block/bflogin/default.aspx", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/login/redirect-target?pSKey=TEST_SKEY", http.StatusFound)
	})
	mux.HandleFunc("/login/redirect-target", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	mux.HandleFunc("/Login/Index", func(w http.ResponseWriter, _ *http.Request) {
		writeHTML(w, happyIndexBody("TKN"))
	})
	mux.HandleFunc("/Login/InitLogin", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, happyInitBody("https://app.example/auth"))
	})
	return mux
}

// serviceTestMux composes init + poll + finalize stubs so that one
// httptest server can drive a full poll sequence end-to-end.
// pollResult is the ResultMessage to return; if "" the poll route is
// not mounted (forces test to call only StartQRLogin).
func serviceTestMux(pollResult string, setStep4Cookie bool) *http.ServeMux {
	mux := fullInitMux()
	if pollResult != "" {
		mux.HandleFunc("/QRLogin/CheckLoginStatus", func(w http.ResponseWriter, _ *http.Request) {
			writeJSON(w, pollResponseBody(pollResult))
		})
	}
	// Finalize routes — only matter when poll says "Success".
	mux.HandleFunc("/QRLogin/QRLogin", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	mux.HandleFunc("/Login/SendLogin", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, happySendLoginBody())
	})
	var returnCalls int
	mux.HandleFunc("/beanfun_block/bflogin/return.aspx", func(w http.ResponseWriter, _ *http.Request) {
		returnCalls++
		if returnCalls == 1 {
			w.WriteHeader(http.StatusOK)
			return
		}
		if setStep4Cookie {
			http.SetCookie(w, &http.Cookie{Name: "bfWebToken", Value: "FULL_FLOW_TOKEN", Path: "/"})
		}
		w.WriteHeader(http.StatusOK)
	})
	return mux
}

// pollSequenceMux serves one ResultMessage per poll call so a running loop can advance through
// states; the last entry repeats. serviceTestMux serves a single fixed result and cannot express a
// transition.
func pollSequenceMux(results []string, setStep4Cookie bool) (*http.ServeMux, *atomic.Int32) {
	var calls atomic.Int32
	mux := serviceTestMux("", setStep4Cookie)
	mux.HandleFunc("/QRLogin/CheckLoginStatus", func(w http.ResponseWriter, _ *http.Request) {
		i := int(calls.Add(1)) - 1
		if i >= len(results) {
			i = len(results) - 1
		}
		writeJSON(w, pollResponseBody(results[i]))
	})
	return mux, &calls
}

// newTickFixture builds a service plus a client and pendingQR without going through StartQRLogin, so
// no heartbeat is registered and a test can drive qrPollTick with no concurrent tick racing it.
func newTickFixture(t *testing.T, srv *httptest.Server) (*LoginService, *BeanfunClient, *qrLoginInit) {
	t.Helper()
	eps := stubEndpoints(t, srv)
	s := NewLoginServiceWithEndpoints(eps, bgtask.New())
	client, err := NewBeanfunClientWithEndpoints(eps)
	if err != nil {
		t.Fatalf("new client: %v", err)
	}
	init, err := client.initQRLogin(context.Background(), "SK")
	if err != nil {
		t.Fatalf("initQRLogin: %v", err)
	}
	return s, client, init
}

func newPendingAttempt(t *testing.T, s *LoginService) (*BeanfunClient, *qrLoginInit, uint64) {
	t.Helper()
	client, err := NewBeanfunClientWithEndpoints(s.endpoints)
	if err != nil {
		t.Fatalf("new client: %v", err)
	}
	init, err := client.initQRLogin(context.Background(), "SK")
	if err != nil {
		t.Fatalf("initQRLogin: %v", err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return client, init, s.qrGeneration
}

func TestLoginService_StartQRLogin(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(fullInitMux())
	t.Cleanup(srv.Close)
	s := NewLoginServiceWithEndpoints(stubEndpoints(t, srv), bgtask.New())

	got, err := s.StartQRLogin()
	if err != nil {
		t.Fatalf("StartQRLogin: %v", err)
	}
	if got.BitmapBase64 != sampleQRBase64 {
		t.Errorf("BitmapBase64 mismatch")
	}
	if got.Deeplink != "https://app.example/auth" {
		t.Errorf("Deeplink = %q", got.Deeplink)
	}
}

func TestLoginService_QRStatus_NoActiveSession(t *testing.T) {
	t.Parallel()
	// No StartQRLogin → pendingQR is nil → expect Expired (a graceful
	// signal for the frontend to call StartQRLogin again).
	srv := httptest.NewServer(http.NewServeMux())
	t.Cleanup(srv.Close)
	s := NewLoginServiceWithEndpoints(stubEndpoints(t, srv), bgtask.New())

	if got := s.QRStatusNow(); got.Status != QRStatusExpired {
		t.Errorf("got %q, want %q", got.Status, QRStatusExpired)
	}
}

func TestLoginService_QRStatus_PollPending(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(serviceTestMux("Wait Login", false))
	t.Cleanup(srv.Close)
	s, client, init := newTickFixture(t, srv)

	s.qrPollTick(context.Background(), 0, client, init)

	if got := s.QRStatusNow(); got.Status != QRStatusPending {
		t.Errorf("got %q, want %q", got.Status, QRStatusPending)
	}
}

func TestLoginService_QRStatus_PollExpiredClearsState(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(serviceTestMux("Token Expired", false))
	t.Cleanup(srv.Close)
	s, client, init := newTickFixture(t, srv)

	if delay := s.qrPollTick(context.Background(), 0, client, init); delay != 0 {
		t.Errorf("delay = %v, want 0 (expired ends the loop)", delay)
	}
	if got := s.QRStatusNow(); got.Status != QRStatusExpired {
		t.Errorf("got %q, want %q", got.Status, QRStatusExpired)
	}
	s.mu.Lock()
	pending := s.pendingQR
	s.mu.Unlock()
	if pending != nil {
		t.Error("pendingQR should be cleared after Expired")
	}
	// The cache keeps reporting Expired without another poll.
	if got2 := s.QRStatusNow(); got2.Status != QRStatusExpired {
		t.Errorf("after Expired, got %q, want %q (state should stay cleared)", got2.Status, QRStatusExpired)
	}
}

func TestLoginService_QRStatus_PollApprovedRunsFinalize(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(serviceTestMux("Success", true))
	t.Cleanup(srv.Close)
	s, client, init := newTickFixture(t, srv)

	if delay := s.qrPollTick(context.Background(), 0, client, init); delay != 0 {
		t.Errorf("delay = %v, want 0 (approved ends the loop)", delay)
	}
	if got := s.QRStatusNow(); got.Status != QRStatusApproved {
		t.Fatalf("got %q, want %q", got.Status, QRStatusApproved)
	}
	// Session must be stashed and carry the token from step 4.
	_, sess := s.snapshot("1")
	s.mu.Lock()
	pending := s.pendingQR
	s.mu.Unlock()
	if sess == nil {
		t.Fatal("session not stashed after Approved")
	}
	if sess.WebToken != "FULL_FLOW_TOKEN" {
		t.Errorf("WebToken = %q, want FULL_FLOW_TOKEN", sess.WebToken)
	}
	if pending != nil {
		t.Error("pendingQR should be cleared after Approved")
	}
	// Stringer should redact secrets.
	if strings.Contains(sess.String(), "FULL_FLOW_TOKEN") {
		t.Error("Session.String() leaked WebToken")
	}
}

func TestLoginService_QRStatus_PollServerError(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(serviceTestMux("Mystery Status", false))
	t.Cleanup(srv.Close)
	s, client, init := newTickFixture(t, srv)

	// An unrecognised message is not terminal: the loop keeps going and the cache carries the
	// message. The LoginError kind does not survive the cache, and never crossed IPC either.
	if delay := s.qrPollTick(context.Background(), 0, client, init); delay != qrPollInterval {
		t.Errorf("delay = %v, want %v", delay, qrPollInterval)
	}
	st := s.cachedQRState()
	if !strings.Contains(st.Error, "unexpected server message") {
		t.Errorf("Error = %q, want it to mention %q", st.Error, "unexpected server message")
	}
}

func withShortCooldown(t *testing.T, d time.Duration) {
	t.Helper()
	orig := qrMintCooldown
	qrMintCooldown = d
	t.Cleanup(func() { qrMintCooldown = orig })
}

func TestMintCooldown(t *testing.T) {
	withShortCooldown(t, 50*time.Millisecond)
	srv := httptest.NewServer(http.NewServeMux())
	t.Cleanup(srv.Close)
	s := NewLoginServiceWithEndpoints(stubEndpoints(t, srv), bgtask.New())

	if got := s.mintCooldownRemaining(); got != 0 {
		t.Fatalf("fresh service: remaining = %v, want 0", got)
	}

	s.armCooldownIfBlocked(ErrIPBlocked())
	if got := s.mintCooldownRemaining(); got <= 0 {
		t.Fatalf("after arming: remaining = %v, want > 0", got)
	}
	time.Sleep(60 * time.Millisecond)
	if got := s.mintCooldownRemaining(); got != 0 {
		t.Errorf("after the window: remaining = %v, want 0", got)
	}
}

// TestArmCooldownIgnoresOtherErrors is the guard against locking the
// button on every ordinary failure.
func TestArmCooldownIgnoresOtherErrors(t *testing.T) {
	withShortCooldown(t, time.Minute)
	srv := httptest.NewServer(http.NewServeMux())
	t.Cleanup(srv.Close)
	s := NewLoginServiceWithEndpoints(stubEndpoints(t, srv), bgtask.New())

	for _, err := range []error{
		ErrMissingSessionKey(),
		ErrLoginRequired(),
		ErrSessionExpired(),
		errors.New("some transport blip"),
		nil,
	} {
		s.armCooldownIfBlocked(err)
		if got := s.mintCooldownRemaining(); got != 0 {
			t.Fatalf("%v armed the cooldown (remaining %v), want untouched", err, got)
		}
	}
}

func TestStartQRLoginInCooldownMakesNoRequest(t *testing.T) {
	withShortCooldown(t, time.Minute)

	var requests atomic.Int32
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		w.WriteHeader(http.StatusOK)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	s := NewLoginServiceWithEndpoints(stubEndpoints(t, srv), bgtask.New())

	s.armCooldownIfBlocked(ErrIPBlocked())

	_, err := s.StartQRLogin()
	// Errorf, not Fatalf: the request-count assertion below is the one
	// this test exists for, and a Fatalf here would skip it.
	var le *LoginError
	if !errors.As(err, &le) || le.Kind != KindIPBlocked {
		t.Errorf("got %v, want KindIPBlocked", err)
	}
	// The point of this test: refusing locally is worthless if the
	// request still went out.
	if got := requests.Load(); got != 0 {
		t.Errorf("StartQRLogin issued %d request(s) while in cooldown, want 0", got)
	}
}

// TestQRPollLoopStopsOnIPBlock replaces the old poll-in-cooldown test. The subject moved:
// the loop, not the frontend, now owns the cadence, so what has to be true is that a blocked poll
// ends the loop after exactly one request instead of re-arming the cooldown forever.
func TestQRPollLoopStopsOnIPBlock(t *testing.T) {
	withShortCooldown(t, time.Minute)

	var pollRequests atomic.Int32
	mux := fullInitMux()
	mux.HandleFunc("/QRLogin/CheckLoginStatus", func(w http.ResponseWriter, r *http.Request) {
		pollRequests.Add(1)
		http.Redirect(w, r, "/TW/BlockIPMessage.htm", http.StatusFound)
	})
	mux.HandleFunc("/TW/BlockIPMessage.htm", func(w http.ResponseWriter, _ *http.Request) {
		writeHTML(w, "<html>locked</html>")
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	s, client, init := newTickFixture(t, srv)

	if delay := s.qrPollTick(context.Background(), 0, client, init); delay != 0 {
		t.Errorf("delay = %v, want 0 — a blocked poll must end the loop", delay)
	}
	if armed := s.mintCooldownRemaining(); armed <= 0 {
		t.Fatalf("cooldown not armed after the blocked poll (got %v)", armed)
	}
	if got := pollRequests.Load(); got != 1 {
		t.Errorf("poll endpoint hit %d times, want 1", got)
	}
	st := s.cachedQRState()
	if !strings.Contains(st.Error, "ip temporarily blocked") {
		t.Errorf("Error = %q, want it to carry the block message", st.Error)
	}
}

// TestKeepAliveTick covers the delay decision for all three response
// shapes. The cooldown column is the point: true for a block and false
// for a 500 is the difference between the block being noticed and the
// block informing anything.
func TestKeepAliveTick(t *testing.T) {
	const echoPath = "/beanfun_block/generic_handlers/echo_token.ashx"
	tests := []struct {
		name         string
		install      func(*http.ServeMux)
		wantDelay    time.Duration
		wantLog      string
		wantNoLog    string
		wantCooldown bool
		wantEnded    bool
	}{
		{
			name: "ping ok",
			install: func(mux *http.ServeMux) {
				mux.HandleFunc(echoPath, func(w http.ResponseWriter, r *http.Request) {
					writeJS(w, echoLoggedIn)
				})
			},
			wantDelay: keepAliveIntervalOK,
			wantLog:   "keep-alive: ping ok",
		},
		{
			name: "logged out",
			install: func(mux *http.ServeMux) {
				mux.HandleFunc(echoPath, func(w http.ResponseWriter, r *http.Request) {
					writeJS(w, echoLoggedOut)
				})
			},
			wantDelay: 0,
			wantLog:   "keep-alive: session logged out",
			wantNoLog: "keep-alive: ping ok",
			wantEnded: true,
		},
		{
			name: "server error",
			install: func(mux *http.ServeMux) {
				mux.HandleFunc(echoPath, func(w http.ResponseWriter, r *http.Request) {
					w.WriteHeader(http.StatusInternalServerError)
				})
			},
			wantDelay: keepAliveIntervalFail,
			wantLog:   "keep-alive: ping failed",
			wantNoLog: "keep-alive: ping ok",
		},
		{
			name: "ip blocked",
			install: func(mux *http.ServeMux) {
				mux.HandleFunc(echoPath, func(w http.ResponseWriter, r *http.Request) {
					http.Redirect(w, r, "/TW/BlockIPMessage.htm", http.StatusFound)
				})
				mux.HandleFunc("/TW/BlockIPMessage.htm", func(w http.ResponseWriter, r *http.Request) {
					writeHTML(w, "<html>locked</html>")
				})
			},
			wantDelay:    keepAliveIntervalBlocked,
			wantLog:      "ip blocked, backing off",
			wantNoLog:    "keep-alive: ping ok",
			wantCooldown: true,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			withShortCooldown(t, time.Minute)
			logs := captureLogs(t)

			mux := http.NewServeMux()
			tt.install(mux)
			srv := httptest.NewServer(mux)
			t.Cleanup(srv.Close)

			endpoints := stubEndpoints(t, srv)
			c, err := NewBeanfunClientWithEndpoints(endpoints)
			if err != nil {
				t.Fatal(err)
			}
			s := NewLoginServiceWithEndpoints(endpoints, bgtask.New())
			addTestLogin(t, s, c, "")
			var ended []SessionEnded
			s.OnSessionEnded = func(ev SessionEnded) { ended = append(ended, ev) }

			got := s.keepAliveTick(context.Background(), "1", c)

			if got != tt.wantDelay {
				t.Errorf("delay = %v, want %v", got, tt.wantDelay)
			}
			out := logs.String()
			if !strings.Contains(out, tt.wantLog) {
				t.Errorf("log missing %q:\n%s", tt.wantLog, out)
			}
			if tt.wantNoLog != "" && strings.Contains(out, tt.wantNoLog) {
				t.Errorf("log should not contain %q:\n%s", tt.wantNoLog, out)
			}
			if armed := s.mintCooldownRemaining() > 0; armed != tt.wantCooldown {
				t.Errorf("cooldown armed = %v, want %v", armed, tt.wantCooldown)
			}
			if tt.wantEnded {
				if len(ended) != 1 || ended[0].Reason != "expired" || ended[0].LoginID != "1" {
					t.Errorf("OnSessionEnded calls = %+v, want one with reason expired for login 1", ended)
				}
				if cl, sess := s.snapshot("1"); cl != nil || sess != nil {
					t.Errorf("Snapshot = (%v, %v), want the session cleared", cl, sess)
				}
			} else {
				if len(ended) != 0 {
					t.Errorf("OnSessionEnded calls = %+v, want none", ended)
				}
				if cl, _ := s.snapshot("1"); cl == nil {
					t.Error("session was cleared on a tick that did not end it")
				}
			}
		})
	}
}

// TestEndSessionIfCurrent_StaleClientIgnored: a tick from a superseded client must not log out the
// login that replaced it.
func TestEndSessionIfCurrent_StaleClientIgnored(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(http.NewServeMux())
	t.Cleanup(srv.Close)
	eps := stubEndpoints(t, srv)
	s := NewLoginServiceWithEndpoints(eps, bgtask.New())
	stale, err := NewBeanfunClientWithEndpoints(eps)
	if err != nil {
		t.Fatal(err)
	}
	current, err := NewBeanfunClientWithEndpoints(eps)
	if err != nil {
		t.Fatal(err)
	}
	addTestLogin(t, s, current, "")
	calls := 0
	s.OnSessionEnded = func(SessionEnded) { calls++ }

	if s.endSessionIfCurrent("1", stale) {
		t.Error("EndSessionIfCurrent(stale) = true, want false")
	}
	if cl, sess := s.snapshot("1"); cl != current || sess == nil {
		t.Errorf("Snapshot = (%v, %v), want the newer session kept", cl, sess)
	}
	if !slices.Contains(s.mgr.List(), keepAliveTaskPrefix+"1") {
		t.Error("keep-alive was stopped by a stale caller")
	}
	if calls != 0 {
		t.Errorf("OnSessionEnded called %d times, want 0", calls)
	}
	if !s.endSessionIfCurrent("1", current) {
		t.Error("EndSessionIfCurrent(current) = false, want true")
	}
	if slices.Contains(s.mgr.List(), keepAliveTaskPrefix+"1") {
		t.Error("keep-alive still registered after ending the current session")
	}
}

func TestSessionEndedEventLiteral(t *testing.T) {
	if SessionEndedEvent != "beanfun:session-ended" {
		t.Errorf("SessionEndedEvent = %q; the frontend listener hardcodes the old string", SessionEndedEvent)
	}
}

// TestKeepAliveIntervals pins the absolute cadence and the ordering the blocked interval exists for.
func TestKeepAliveIntervals(t *testing.T) {
	if keepAliveIntervalOK != 8*time.Minute {
		t.Errorf("keepAliveIntervalOK = %v, want 8m", keepAliveIntervalOK)
	}
	if keepAliveIntervalFail != 10*time.Second {
		t.Errorf("keepAliveIntervalFail = %v, want 10s", keepAliveIntervalFail)
	}
	if keepAliveIntervalBlocked != 10*time.Minute {
		t.Errorf("keepAliveIntervalBlocked = %v, want 10m", keepAliveIntervalBlocked)
	}
	if keepAliveIntervalBlocked <= keepAliveIntervalOK {
		t.Errorf("blocked interval %v must exceed the healthy interval %v",
			keepAliveIntervalBlocked, keepAliveIntervalOK)
	}
	// Shorter than the cooldown and every blocked ping would push it out again, which is the bug
	// this replaced.
	if keepAliveIntervalBlocked <= 60*time.Second {
		t.Errorf("blocked interval %v must exceed the 60s cooldown", keepAliveIntervalBlocked)
	}
	if keepAliveIntervalBlocked <= keepAliveIntervalFail {
		t.Errorf("blocked interval %v must back off past the failure interval %v",
			keepAliveIntervalBlocked, keepAliveIntervalFail)
	}
}

// TestArmCooldownOnlyExtends pins the extend-only rule: a caller arming a short cooldown must not
// shorten one that is already longer. With a single 60s constant this is invisible today, so
// without a test the rule would be free to regress.
func TestArmCooldownOnlyExtends(t *testing.T) {
	s := NewLoginService(bgtask.New())

	withShortCooldown(t, time.Hour)
	s.armCooldownIfBlocked(ErrIPBlocked())
	long := s.mintCooldownRemaining()
	if long < 55*time.Minute {
		t.Fatalf("first arm left %v, want roughly an hour", long)
	}

	withShortCooldown(t, time.Second)
	s.armCooldownIfBlocked(ErrIPBlocked())

	if got := s.mintCooldownRemaining(); got < 55*time.Minute {
		t.Errorf("remaining = %v, want the longer cooldown to survive a shorter arm", got)
	}
}

// TestQRPollTick is the tick's contract. The delay column alone cannot tell approved from expired
// (both end the loop), so status and error are asserted separately from it.
func TestQRPollTick(t *testing.T) {
	tests := []struct {
		name        string
		pollResult  string
		step4Cookie bool
		wantDelay   time.Duration
		wantStatus  QRStatus
		wantErrPart string
	}{
		{"wait login keeps polling", "Wait Login", false, 2 * time.Second, QRStatusPending, ""},
		{"failed keeps polling", "Failed", false, 2 * time.Second, QRStatusRetry, ""},
		{"token expired ends loop", "Token Expired", false, 0, QRStatusExpired, ""},
		{"success ends loop", "Success", true, 0, QRStatusApproved, ""},
		{"unknown message keeps polling", "Mystery Status", false, 2 * time.Second, QRStatusExpired, "unexpected server message"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			srv := httptest.NewServer(serviceTestMux(tt.pollResult, tt.step4Cookie))
			t.Cleanup(srv.Close)
			s, client, init := newTickFixture(t, srv)

			got := s.qrPollTick(context.Background(), 0, client, init)
			if got != tt.wantDelay {
				t.Errorf("delay = %v, want %v", got, tt.wantDelay)
			}
			st := s.cachedQRState()
			if st.Status != tt.wantStatus {
				t.Errorf("status = %q, want %q", st.Status, tt.wantStatus)
			}
			if tt.wantErrPart == "" {
				if st.Error != "" {
					t.Errorf("Error = %q, want empty", st.Error)
				}
				return
			}
			if !strings.Contains(st.Error, tt.wantErrPart) {
				t.Errorf("Error = %q, want it to contain %q", st.Error, tt.wantErrPart)
			}
		})
	}
}

// TestQRPollTick_PendingThenApproved is the transition the old fixed-result mux could not express:
// the same loop must keep polling on Wait Login and then finish the login when the answer changes.
func TestQRPollTick_PendingThenApproved(t *testing.T) {
	t.Parallel()
	mux, polls := pollSequenceMux([]string{"Wait Login", "Success"}, true)
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	s, client, init := newTickFixture(t, srv)

	if delay := s.qrPollTick(context.Background(), 0, client, init); delay != qrPollInterval {
		t.Fatalf("first tick delay = %v, want %v", delay, qrPollInterval)
	}
	if st := s.cachedQRState(); st.Status != QRStatusPending {
		t.Fatalf("after first tick status = %q, want %q", st.Status, QRStatusPending)
	}

	if delay := s.qrPollTick(context.Background(), 0, client, init); delay != 0 {
		t.Errorf("second tick delay = %v, want 0", delay)
	}
	if st := s.cachedQRState(); st.Status != QRStatusApproved {
		t.Errorf("after second tick status = %q, want %q", st.Status, QRStatusApproved)
	}
	_, sess := s.snapshot("1")
	if sess == nil || sess.WebToken != "FULL_FLOW_TOKEN" {
		t.Errorf("session = %v, want one carrying FULL_FLOW_TOKEN", sess)
	}
	if got := polls.Load(); got != 2 {
		t.Errorf("poll endpoint hit %d times, want 2", got)
	}
}

// TestQRPollTick_StaleGenerationDiscarded covers the window bgtask.Stop leaves open: it cancels
// without waiting, so a tick from a superseded attempt can still finish and must not write.
func TestQRPollTick_StaleGenerationDiscarded(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(serviceTestMux("Success", true))
	t.Cleanup(srv.Close)
	s, client, init := newTickFixture(t, srv)

	// A newer attempt has started since this tick was registered.
	s.mu.Lock()
	s.qrGeneration = 5
	s.mu.Unlock()

	s.qrPollTick(context.Background(), 4, client, init)

	_, sess := s.snapshot("1")
	if sess != nil {
		t.Error("a superseded tick installed a session")
	}
	if st := s.cachedQRState(); st.Status != QRStatusExpired {
		t.Errorf("status = %q, want %q (the constructor value, untouched)", st.Status, QRStatusExpired)
	}
	if names := s.mgr.List(); len(names) != 0 {
		t.Errorf("bgtask registry = %v, want empty (no keep-alive from a stale login)", names)
	}
}

// TestReset_DiscardsInFlightQRApproval covers a QR tick that captured its generation before Reset
// and finishes after it: the approval must be dropped instead of reviving the session.
func TestReset_DiscardsInFlightQRApproval(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(serviceTestMux("Success", true))
	t.Cleanup(srv.Close)
	s, client, init := newTickFixture(t, srv)

	s.mu.Lock()
	gen := s.qrGeneration
	s.mu.Unlock()
	s.Reset()

	s.qrPollTick(context.Background(), gen, client, init)

	if _, sess := s.snapshot("1"); sess != nil {
		t.Error("a QR approval that finished after Reset installed a session")
	}
	if names := s.mgr.List(); len(names) != 0 {
		t.Errorf("bgtask registry = %v, want empty (no keep-alive after Reset)", names)
	}
}

// TestCancelQRLogin_DiscardsInFlightApprovalAndKeepsLogins covers the back button: an approval that
// finishes after the cancel must not be installed, and the logins already present stay as they were.
func TestCancelQRLogin_DiscardsInFlightApprovalAndKeepsLogins(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(serviceTestMux("Success", true))
	t.Cleanup(srv.Close)
	s, client, init := newTickFixture(t, srv)

	existing, err := NewBeanfunClientWithEndpoints(stubEndpoints(t, srv))
	if err != nil {
		t.Fatalf("new client: %v", err)
	}
	s.mu.Lock()
	gen := s.qrGeneration
	s.installLoginLocked(existing, &Session{}, "", "")
	s.mu.Unlock()
	t.Cleanup(s.mgr.StopAll)

	s.CancelQRLogin()
	s.qrPollTick(context.Background(), gen, client, init)

	if got, _ := s.snapshot("2"); got != nil {
		t.Error("a QR approval that finished after CancelQRLogin installed a login")
	}
	if got, sess := s.snapshot("1"); got != existing || sess == nil {
		t.Error("CancelQRLogin disturbed the existing login")
	}
}

// TestQRErrorState_ScrubsCredentials pins the one thing on this path that could leak: a transport
// error carries the full request URL, and that URL's query is where the session key lives.
func TestQRErrorState_ScrubsCredentials(t *testing.T) {
	t.Parallel()
	prev := QRState{Status: QRStatusPending}
	err := ErrHTTP(&url.Error{
		Op:  "Post",
		URL: "https://tw.newlogin.beanfun.com/QRLogin/CheckLoginStatus?pSKey=SECRET123",
		Err: errors.New("boom"),
	})

	got := qrErrorState(prev, err)

	if got.Status != QRStatusPending {
		t.Errorf("status = %q, want %q (an error must not change the status)", got.Status, QRStatusPending)
	}
	if strings.Contains(got.Error, "SECRET123") {
		t.Fatalf("payload leaked the session key: %q", got.Error)
	}
	if !strings.Contains(got.Error, "<redacted>") {
		t.Errorf("Error = %q, want the redaction marker", got.Error)
	}

	// A bare url.Error is the case ScrubCredentials alone has to catch: ErrHTTP redacts the URL in
	// place at construction, so anything already wrapped is safe without this call.
	raw := &url.Error{
		Op:  "Post",
		URL: "https://tw.newlogin.beanfun.com/QRLogin/CheckLoginStatus?pSKey=SECRET456",
		Err: errors.New("boom"),
	}
	if bare := qrErrorState(prev, raw); strings.Contains(bare.Error, "SECRET456") {
		t.Errorf("unwrapped error leaked the session key: %q", bare.Error)
	}
}

// TestQRStatusNowMakesNoRequest is the claim: the read side is a cache lookup, so the
// frontend's existing 2s refetch costs nothing.
func TestQRStatusNowMakesNoRequest(t *testing.T) {
	t.Parallel()
	var requests atomic.Int32
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		requests.Add(1)
		w.WriteHeader(http.StatusOK)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	s := NewLoginServiceWithEndpoints(stubEndpoints(t, srv), bgtask.New())
	s.publishQRState(0, QRState{Status: QRStatusPending})

	for i := 0; i < 5; i++ {
		if got := s.QRStatusNow(); got.Status != QRStatusPending {
			t.Errorf("call %d: got %q, want %q", i+1, got.Status, QRStatusPending)
		}
	}
	if got := requests.Load(); got != 0 {
		t.Errorf("QRStatusNow issued %d request(s), want 0", got)
	}
}

func TestQRStateChangedEventLiteral(t *testing.T) {
	if QRStateChangedEvent != "beanfun:qr-state-changed" {
		t.Errorf("QRStateChangedEvent = %q; the frontend listener hardcodes the old string",
			QRStateChangedEvent)
	}
}

// TestOnQRStateChanged_PayloadIsScrubbed is the one security check on the push path: the payload's
// error string is the only field that could carry a session key to the frontend.
func TestOnQRStateChanged_PayloadIsScrubbed(t *testing.T) {
	t.Parallel()
	var got []QRState
	s := NewLoginService(bgtask.New())
	s.OnQRStateChanged = func(st QRState) { got = append(got, st) }

	s.publishQRState(0, qrErrorState(QRState{Status: QRStatusPending}, ErrHTTP(&url.Error{
		Op:  "Post",
		URL: "https://tw.newlogin.beanfun.com/QRLogin/CheckLoginStatus?pSKey=SECRET789",
		Err: errors.New("boom"),
	})))

	if len(got) != 1 {
		t.Fatalf("callback fired %d time(s), want 1", len(got))
	}
	if strings.Contains(got[0].Error, "SECRET789") {
		t.Fatalf("pushed payload leaked the session key: %q", got[0].Error)
	}
	if !strings.Contains(got[0].Error, "<redacted>") {
		t.Errorf("Error = %q, want the redaction marker", got[0].Error)
	}
}

// TestOnQRStateChanged_SuppressesRepeats covers the push-shaped-poll trap: an unscanned QR answers
// Wait Login every tick, and emitting each one would be the poll we just removed.
func TestOnQRStateChanged_SuppressesRepeats(t *testing.T) {
	t.Parallel()
	var calls int
	s := NewLoginService(bgtask.New())
	s.OnQRStateChanged = func(QRState) { calls++ }

	pending := QRState{Status: QRStatusPending}
	s.publishQRState(0, pending)
	s.publishQRState(0, pending)
	s.publishQRState(0, pending)
	if calls != 1 {
		t.Errorf("callback fired %d time(s) for three identical states, want 1", calls)
	}

	s.publishQRState(0, QRState{Status: QRStatusApproved})
	if calls != 2 {
		t.Errorf("callback fired %d time(s) after a real change, want 2", calls)
	}
}

// TestOnQRStateChanged_StaleGenerationDoesNotEmit pairs with the write guard: a superseded tick must
// not push either.
func TestOnQRStateChanged_StaleGenerationDoesNotEmit(t *testing.T) {
	t.Parallel()
	var calls int
	s := NewLoginService(bgtask.New())
	s.OnQRStateChanged = func(QRState) { calls++ }
	s.mu.Lock()
	s.qrGeneration = 7
	s.mu.Unlock()

	s.publishQRState(6, QRState{Status: QRStatusApproved})

	if calls != 0 {
		t.Errorf("callback fired %d time(s) for a superseded generation, want 0", calls)
	}
	if st := s.cachedQRState(); st.Status != QRStatusExpired {
		t.Errorf("status = %q, want %q (untouched)", st.Status, QRStatusExpired)
	}
}
