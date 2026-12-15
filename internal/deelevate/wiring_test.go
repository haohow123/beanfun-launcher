package deelevate

import (
	"os"
	"strings"
	"testing"
)

func TestMainWiring_LogFileOpenedAsUser(t *testing.T) {
	t.Parallel()
	src, err := os.ReadFile("../../main.go")
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	if len(src) < 1000 {
		t.Fatalf("main.go is only %d bytes — the path is probably wrong", len(src))
	}
	body := string(src)
	start := strings.Index(body, "func setupLogging()")
	if start < 0 {
		t.Fatal("main.go has no setupLogging")
	}
	body = body[start:]
	if end := strings.Index(body, "\n}\n"); end >= 0 {
		body = body[:end]
	}
	do := strings.Index(body, "deelevate.Do(")
	if do < 0 {
		t.Fatal("setupLogging no longer calls deelevate.Do")
	}
	for _, call := range []string{"os.MkdirAll(", "os.OpenFile("} {
		if i := strings.Index(body, call); i < do {
			t.Errorf("setupLogging calls %s outside deelevate.Do", call)
		}
	}
	if n := strings.Count(body, "os.OpenFile("); n != 1 {
		t.Errorf("setupLogging calls os.OpenFile %d times, want 1", n)
	}
}
