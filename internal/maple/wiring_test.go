package maple

import (
	"os"
	"strings"
	"testing"
)

var mainWiringRequired = []string{
	"maple.StatusChangedEvent",
	"emit(maple.StatusChangedEvent",
	"readyApp.Store(app)",
	"notifyServerOnline, emitStatusChanged)",
}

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
			t.Errorf("main.go no longer contains %q; the status push is disconnected", want)
		}
	}
}
