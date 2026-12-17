package beanfun

import (
	"os"
	"strings"
	"testing"
)

var mainWiringRequired = []string{
	"emit(beanfun.QRStateChangedEvent",
	"loginSvc.OnQRStateChanged =",
	"emit(beanfun.SessionEndedEvent",
	"loginSvc.OnSessionEnded =",
	"emit(beanfun.LoginsChangedEvent",
	"loginSvc.OnLoginsChanged =",
	"readyApp.Load()",
	"readyApp.Store(app)",
}

const mainWiringForbidden = "application.Get()"

func TestMainEmitWiring(t *testing.T) {
	t.Parallel()
	src, err := os.ReadFile("../../main.go")
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	if len(src) < 1000 {
		t.Fatalf("main.go is only %d bytes — the path is probably wrong", len(src))
	}
	for _, want := range mainWiringRequired {
		if !strings.Contains(string(src), want) {
			t.Errorf("main.go no longer contains %q; the QR state push is disconnected", want)
		}
	}
	if strings.Contains(string(src), mainWiringForbidden) {
		t.Errorf("main.go uses %s again; emit through readyApp instead", mainWiringForbidden)
	}
	newAt := strings.Index(string(src), "application.New(")
	storeAt := strings.Index(string(src), "readyApp.Store(app)")
	runAt := strings.Index(string(src), "app.Run()")
	if newAt < 0 || runAt < 0 || storeAt < newAt || storeAt > runAt {
		t.Errorf("readyApp.Store(app) (at %d) must sit between application.New (at %d) and app.Run (at %d)", storeAt, newAt, runAt)
	}
}
