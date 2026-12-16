package diag

import (
	"errors"
	"strings"
	"testing"
)

func TestBoundMethodError_LogsScrubbedAndKeepsDefaultMarshal(t *testing.T) {
	buf := resetForTest(t)

	if got := BoundMethodError(errors.New(`GET /login?skey=SECRET123 failed`)); got != nil {
		t.Fatalf("BoundMethodError() = %s, want nil so Wails marshals the error itself", got)
	}

	out := buf.String()
	if !strings.Contains(out, "bound method error") || !strings.Contains(out, "skey=<redacted>") {
		t.Fatalf("log = %q, want the scrubbed error under \"bound method error\"", out)
	}
	if strings.Contains(out, "SECRET123") {
		t.Fatalf("log = %q, leaks the credential", out)
	}
}
