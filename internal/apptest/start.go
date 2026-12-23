//go:build apptest

package apptest

import (
	"context"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"

	"github.com/haohow123/beanfun-launcher/internal/launcher"
	"github.com/haohow123/beanfun-launcher/internal/maple"
	"github.com/haohow123/beanfun-launcher/internal/reminders"
)

const (
	DirEnv  = "BEANFUN_APPTEST_DIR"
	AppName = "beanfun-launcher-apptest"
)

var BrowserArgs = []string{
	"--remote-debugging-port=9251",
	`--host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE *.localhost , EXCLUDE 127.0.0.1"`,
}

func Start() {
	dir := os.Getenv(DirEnv)
	if !filepath.IsAbs(dir) {
		log.Fatalf("apptest: %s must be an absolute path to an empty folder", DirEnv)
	}
	for name, sub := range map[string]string{"APPDATA": "Roaming", "LOCALAPPDATA": "Local", "TEMP": "Temp", "TMP": "Temp"} {
		path := filepath.Join(dir, sub)
		if err := os.MkdirAll(path, 0o700); err != nil {
			log.Fatal(err)
		}
		if err := os.Setenv(name, path); err != nil {
			log.Fatal(err)
		}
	}

	s := &server{}
	listener, err := net.Listen("tcp", serverAddr)
	if err != nil {
		log.Fatal(err)
	}
	go func() { log.Fatal(http.Serve(listener, s.handler())) }()

	http.DefaultTransport = &http.Transport{DialContext: s.dial, DialTLSContext: s.dial}
	launcher.Isolate(s.report, s.recordStart)
	reminders.Isolate(s.report)
	maple.ReplaceDialer(func(context.Context, string) error { return nil })
}
