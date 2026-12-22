//go:build windows

package deelevate

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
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
	got, err := runUnder(context.Background(), 0, nil, cmdExe(t), []string{"/c", "echo hello& exit 7"})
	if err != nil {
		t.Fatalf("runUnder: %v", err)
	}
	if got.ExitCode != 7 || strings.TrimSpace(string(got.Stdout)) != "hello" {
		t.Fatalf("runUnder = %d, %q; want 7, hello", got.ExitCode, got.Stdout)
	}
}

func TestRunUnder_UsesGivenParentAndEnvironment(t *testing.T) {
	system := filepath.Dir(cmdExe(t))
	parent := exec.Command(filepath.Join(system, "ping.exe"), "-n", "120", "127.0.0.1")
	if err := parent.Start(); err != nil {
		t.Fatalf("start parent: %v", err)
	}
	t.Cleanup(func() {
		_ = parent.Process.Kill()
		_ = parent.Wait()
	})
	handle, err := windows.OpenProcess(windows.PROCESS_CREATE_PROCESS|windows.PROCESS_DUP_HANDLE, false, uint32(parent.Process.Pid))
	if err != nil {
		t.Fatalf("OpenProcess: %v", err)
	}
	defer func() { _ = windows.CloseHandle(handle) }()
	env, err := windows.GetCurrentProcessToken().Environ(false)
	if err != nil {
		t.Fatalf("Environ: %v", err)
	}
	t.Setenv("BFL_INHERITED", "launcher")
	env = append(env, "BFL_GIVEN=desktop")

	script := `"$((Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId) [$env:BFL_GIVEN] [$env:BFL_INHERITED]"`
	powershell := filepath.Join(system, "WindowsPowerShell", "v1.0", "powershell.exe")
	got, err := runUnder(context.Background(), handle, env, powershell, []string{"-NoProfile", "-Command", script})
	if err != nil {
		t.Fatalf("runUnder: %v", err)
	}
	want := fmt.Sprintf("%d [desktop] []", parent.Process.Pid)
	if out := strings.TrimSpace(string(got.Stdout)); out != want {
		t.Fatalf("child reports %q, want %q", out, want)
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

func TestElevationType_MatchesToken(t *testing.T) {
	tok := windows.GetCurrentProcessToken()
	kind, err := elevationType(tok)
	if err != nil {
		t.Fatalf("elevationType: %v", err)
	}
	if kind < 1 || kind > 3 {
		t.Fatalf("elevationType = %d, want 1, 2 or 3", kind)
	}
	if kind == tokenElevationTypeFull && !tok.IsElevated() {
		t.Fatal("a full token is not elevated")
	}
}
