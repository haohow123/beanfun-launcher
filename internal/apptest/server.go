//go:build apptest

package apptest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
)

const (
	serverAddr = "127.0.0.1:9250"

	launchBlobStart = "8bdbce0dffb4a3c29ffa923406cb023b14349adc047cb44786f72020d6e396813e8e5482c47cb44786f72020d6e396813e8e5482c47cb44786f72020d6e396813e8e5482c47cb44786f72020df9a7e8a4c626e80fc2086fed3104560ca61d60a314851969e7297fd2f5351561199d7c477b443da69bfd4b89969b3184fea599325ad40d0798c7b039c6f7b61b208f796318a6b149"
	firstBlobEnd    = "f87205b34bbce20a"
	secondBlobEnd   = "80e474908869cf4c"
	encryptedOTP    = "ABCD1234AF90FC7931BAC3EAD2A238C7F74F33FD"

	secondAccountSN = "1000002"

	reminderList = `{"items":[{"name":"每日任務","every":"day","interval":1},{"name":"公會活動","kind":"notice","every":"day","interval":1,"time":"21:00"}]}`
)

var fakedHosts = []string{
	"login.beanfun.com",
	"tw.beanfun.com",
	"tw.newlogin.beanfun.com",
	"haohow123.github.io",
}

type server struct {
	mu         sync.Mutex
	approved   bool
	logins     int
	returns    int
	unexpected []string
	started    []string
	gameClosed bool
	clipboard  string
}

func (s *server) dialGame(context.Context, string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.gameClosed {
		return errors.New("apptest: the game server is closed")
	}
	return nil
}

func (s *server) setGameClosed(closed bool) http.HandlerFunc {
	return func(http.ResponseWriter, *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.gameClosed = closed
	}
}

func (s *server) recordStart(path string, args []string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.started = append([]string{path}, args...)
}

func (s *server) report(what string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !slices.Contains(s.unexpected, what) {
		s.unexpected = append(s.unexpected, what)
	}
}

func (s *server) dial(ctx context.Context, network, addr string) (net.Conn, error) {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	if !slices.Contains(fakedHosts, host) {
		s.report("connection to " + addr)
		return nil, fmt.Errorf("apptest: %s is not faked", addr)
	}
	var d net.Dialer
	return d.DialContext(ctx, network, serverAddr)
}

func (s *server) handler() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("tw.beanfun.com/beanfun_block/bflogin/default.aspx", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "https://tw.newlogin.beanfun.com/checkin_step2.aspx?skey=FAKE_SESSION_KEY", http.StatusFound)
	})
	mux.HandleFunc("tw.newlogin.beanfun.com/checkin_step2.aspx", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "https://login.beanfun.com/Login/Index?pSKey=FAKE_SESSION_KEY", http.StatusFound)
	})
	mux.HandleFunc("login.beanfun.com/Login/Index", func(w http.ResponseWriter, _ *http.Request) {
		write(w, "text/html", `<input name="__RequestVerificationToken" type="hidden" value="FAKE_TOKEN" />`)
	})
	mux.HandleFunc("login.beanfun.com/Login/InitLogin", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, map[string]any{"Result": 0, "ResultData": map[string]any{"QRImage": qrImage(), "DeepLink": "https://app.example/fake"}})
	})
	mux.HandleFunc("login.beanfun.com/QRLogin/CheckLoginStatus", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, map[string]any{"ResultMessage": s.scanResult(), "ResultData": map[string]any{}})
	})
	mux.HandleFunc("login.beanfun.com/QRLogin/QRLogin", func(http.ResponseWriter, *http.Request) {})
	mux.HandleFunc("login.beanfun.com/Login/SendLogin", func(w http.ResponseWriter, _ *http.Request) {
		write(w, "text/html", `<form action="https://tw.beanfun.com/beanfun_block/bflogin/return.aspx" method="post">
<input type="hidden" name="SessionKey" value="FAKE_SESSION_KEY" />
<input type="hidden" name="AuthKey" value="FAKE_AUTH_KEY" />
<input type="hidden" name="ServiceCode" value="" />
<input type="hidden" name="ServiceRegion" value="" />
<input type="hidden" name="ServiceAccountSN" value="0" />
</form>`)
	})
	mux.HandleFunc("tw.beanfun.com/beanfun_block/bflogin/return.aspx", func(w http.ResponseWriter, _ *http.Request) {
		if s.isSecondReturn() {
			http.SetCookie(w, &http.Cookie{Name: "bfWebToken", Value: "FAKE_WEB_TOKEN", Path: "/"})
		}
	})
	mux.HandleFunc("tw.beanfun.com/beanfun_block/generic_handlers/echo_token.ashx", func(w http.ResponseWriter, _ *http.Request) {
		write(w, "application/x-javascript", fmt.Sprintf(`BeanFunBlock.EchoTokenResult({ResultCode:1, ResultDesc: "User is logged in.", MainAccountID : "fake%04d" });`, s.loginCount()))
	})
	mux.HandleFunc("tw.beanfun.com/beanfun_block/auth.aspx", func(http.ResponseWriter, *http.Request) {})
	mux.HandleFunc("tw.beanfun.com/beanfun_block/game_zone/game_server_account_list.aspx", func(w http.ResponseWriter, _ *http.Request) {
		write(w, "text/html", accountRow("T9test0000000001", "1000001", "測試角色甲")+accountRow("T9test0000000002", secondAccountSN, "測試角色乙"))
	})
	mux.HandleFunc("tw.beanfun.com/beanfun_block/game_zone/game_start_step2.aspx", func(w http.ResponseWriter, r *http.Request) {
		blob := launchBlobStart + firstBlobEnd
		if strings.Contains(r.URL.RawQuery, secondAccountSN) {
			blob = launchBlobStart + secondBlobEnd
		}
		write(w, "text/html", fmt.Sprintf(`<script>
var stuff = "GetResultByLongPolling&key=FAKEKEY";
var foo = MyAccountData.ServiceAccountCreateTime + "u_k=u_v";
var bar = ServiceAccountCreateTime: "2024-01-15 12:34:56";
var m_objData = {"region": "TW;Production", "sn": "FAKEKEY", "data": "%s"};
</script>`, blob))
	})
	mux.HandleFunc("tw.beanfun.com/beanfun_block/generic_handlers/get_webstart_otp_v2.ashx", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, map[string]any{"result": 1, "data": encryptedOTP, "message": nil})
	})
	mux.HandleFunc("haohow123.github.io/windows-discord-reminders/preset.json", func(w http.ResponseWriter, _ *http.Request) {
		write(w, "application/json", reminderList)
	})

	mux.HandleFunc("HEAD tw.beanfun.com/{$}", func(http.ResponseWriter, *http.Request) {})

	mux.HandleFunc("POST 127.0.0.1/game/close", s.setGameClosed(true))
	mux.HandleFunc("POST 127.0.0.1/game/open", s.setGameClosed(false))
	mux.HandleFunc("POST 127.0.0.1/approve", func(http.ResponseWriter, *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.approved = true
	})
	mux.HandleFunc("GET 127.0.0.1/started", func(w http.ResponseWriter, _ *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		writeJSON(w, append([]string{}, s.started...))
	})
	mux.HandleFunc("GET 127.0.0.1/clipboard", func(w http.ResponseWriter, _ *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		_, _ = io.WriteString(w, s.clipboard)
	})
	mux.HandleFunc("GET 127.0.0.1/unexpected", func(w http.ResponseWriter, _ *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		writeJSON(w, append([]string{}, s.unexpected...))
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		s.report("request to " + r.Host + r.URL.Path)
		http.NotFound(w, r)
	})
	return mux
}

func (s *server) scanResult() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.approved {
		return "Wait Login"
	}
	s.approved = false
	s.logins++
	return "Success"
}

func (s *server) loginCount() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.logins
}

func (s *server) isSecondReturn() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.returns++
	return s.returns%2 == 0
}

func accountRow(sid, sn, name string) string {
	return fmt.Sprintf(`<li class="" onclick="javascript:CheckGameStart('%s')"><div id="%s" sn="%s" name="%s" inherited="false" visible="1" class="Account">%s</div></li>`, sid, sid, sn, name, name)
}

func qrImage() string {
	img := image.NewGray(image.Rect(0, 0, 200, 200))
	for i := range img.Pix {
		if (i%200/20+i/200/20)%2 == 0 {
			img.Pix[i] = 255
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return base64.StdEncoding.EncodeToString(buf.Bytes())
}

func write(w http.ResponseWriter, contentType, body string) {
	w.Header().Set("Content-Type", contentType+"; charset=utf-8")
	_, _ = io.WriteString(w, body)
}

func writeJSON(w http.ResponseWriter, body any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(body)
}
