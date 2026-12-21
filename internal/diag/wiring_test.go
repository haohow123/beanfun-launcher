package diag

import (
	"os"
	"strings"
	"testing"
)

var wiringRequired = []string{
	"diag.MarkStart()",
	"ErrorHandler: diag.WebviewError",
	"RegisterHook(events.Common.WindowRuntimeReady",
	"diag.NoteRuntimeReady()",
}

func TestMainWiring(t *testing.T) {
	t.Parallel()
	src, err := os.ReadFile("../../main.go")
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	if len(src) < 1000 {
		t.Fatalf("main.go is only %d bytes — the path is probably wrong", len(src))
	}
	for _, want := range wiringRequired {
		if !strings.Contains(string(src), want) {
			t.Errorf("main.go no longer contains %q; the diagnostic wiring is gone", want)
		}
	}
}

func TestMainRegistersEveryServiceWithDiagOptions(t *testing.T) {
	t.Parallel()
	src, err := os.ReadFile("../../main.go")
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	main := string(src)
	if n := strings.Count(main, "application.NewService("); n != 0 {
		t.Errorf("main.go registers %d service(s) with application.NewService; their errors would not be logged", n)
	}
	registered := strings.Count(main, "application.NewServiceWithOptions(")
	withDiag := strings.Count(main, ", diag.ServiceOptions),")
	if registered == 0 || registered != withDiag {
		t.Errorf("main.go registers %d service(s), %d of them with diag.ServiceOptions; want all", registered, withDiag)
	}
}
