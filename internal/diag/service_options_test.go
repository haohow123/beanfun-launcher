//go:build windows || darwin

package diag

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

type failingService struct{}

func (*failingService) Fail() error {
	return errors.New(`GET /login?skey=SECRET123 failed`)
}

func callFail(t *testing.T, service application.Service) error {
	t.Helper()
	application.New(application.Options{})
	bindings := application.NewBindings(nil, nil)
	if err := bindings.Add(service); err != nil {
		t.Fatalf("Add: %v", err)
	}
	method := bindings.Get(&application.CallOptions{
		MethodName: "github.com/haohow123/beanfun-launcher/internal/diag.failingService.Fail",
	})
	if method == nil {
		t.Fatal("Fail is not bound under the expected name")
	}
	_, err := method.Call(context.Background(), nil)
	if err == nil {
		t.Fatal("Call() = nil error, want the error Fail returns")
	}
	return err
}

func TestServiceOptions_WailsLogsAServiceMethodError(t *testing.T) {
	buf := resetForTest(t)

	err := callFail(t, application.NewServiceWithOptions(&failingService{}, ServiceOptions))

	out := buf.String()
	if !strings.Contains(out, "bound method error") || !strings.Contains(out, "skey=<redacted>") {
		t.Fatalf("log = %q, want the scrubbed error under \"bound method error\"", out)
	}
	if strings.Contains(out, "SECRET123") {
		t.Fatalf("log = %q, leaks the credential", out)
	}
	if !strings.Contains(err.Error(), "failed") {
		t.Fatalf("Call() error = %q, want Wails' own marshalling of the returned error", err)
	}
}

func TestServiceWithoutOptions_WailsDoesNotLog(t *testing.T) {
	buf := resetForTest(t)

	_ = callFail(t, application.NewService(&failingService{}))

	if out := buf.String(); strings.Contains(out, "bound method error") {
		t.Fatalf("log = %q; Wails now logs without per-service options, so diag.ServiceOptions may log twice", out)
	}
}
