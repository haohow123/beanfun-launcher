//go:build windows

package deelevate

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func cmdExe(t *testing.T) string {
	t.Helper()
	dir, err := windows.GetSystemDirectory()
	if err != nil {
		t.Fatalf("GetSystemDirectory: %v", err)
	}
	return filepath.Join(dir, "cmd.exe")
}

func TestRunUnder_OutputAndExitCode(t *testing.T) {
	self, err := windows.OpenProcess(windows.PROCESS_CREATE_PROCESS|windows.PROCESS_DUP_HANDLE, false, windows.GetCurrentProcessId())
	if err != nil {
		t.Fatalf("OpenProcess: %v", err)
	}
	defer func() { _ = windows.CloseHandle(self) }()
	env, err := windows.GetCurrentProcessToken().Environ(false)
	if err != nil {
		t.Fatalf("Environ: %v", err)
	}
	tests := []struct {
		name   string
		parent windows.Handle
		env    []string
	}{
		{"direct", 0, nil},
		{"explicit parent and environment", self, env},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := runUnder(context.Background(), tc.parent, tc.env, cmdExe(t), []string{"/c", "echo hello& exit 7"})
			if err != nil {
				t.Fatalf("runUnder: %v", err)
			}
			if got.ExitCode != 7 || strings.TrimSpace(string(got.Stdout)) != "hello" {
				t.Fatalf("runUnder = %d, %q; want 7, hello", got.ExitCode, got.Stdout)
			}
		})
	}
}

func TestRunUnder_ContextStopsProcess(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	start := time.Now()
	_, err := runUnder(ctx, 0, nil, cmdExe(t), []string{"/c", "ping -n 30 127.0.0.1"})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("runUnder = %v, want %v", err, context.DeadlineExceeded)
	}
	if took := time.Since(start); took > 15*time.Second {
		t.Fatalf("runUnder returned after %v", took)
	}
}

func TestRun_RunsOrRefuses(t *testing.T) {
	got, err := Run(context.Background(), cmdExe(t), "/c", "exit 7")
	switch {
	case err == nil && got.ExitCode == 7:
		t.Logf("Run ran (elevated=%v)", windows.GetCurrentProcessToken().IsElevated())
	case errors.Is(err, ErrNoDesktopUser):
		t.Logf("Run refused: %v", err)
	default:
		t.Fatalf("Run = %+v, %v; want exit code 7 or ErrNoDesktopUser", got, err)
	}
}
