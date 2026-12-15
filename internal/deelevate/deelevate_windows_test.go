//go:build windows

package deelevate

import (
	"errors"
	"runtime"
	"testing"

	"golang.org/x/sys/windows"
)

func selfImpersonationToken(t *testing.T) windows.Token {
	t.Helper()
	var self windows.Token
	if err := windows.OpenProcessToken(windows.CurrentProcess(), windows.TOKEN_DUPLICATE|windows.TOKEN_QUERY, &self); err != nil {
		t.Fatalf("OpenProcessToken: %v", err)
	}
	defer func() { _ = self.Close() }()
	var imp windows.Token
	if err := windows.DuplicateTokenEx(self, windows.TOKEN_IMPERSONATE|windows.TOKEN_QUERY, nil, windows.SecurityImpersonation, windows.TokenImpersonation, &imp); err != nil {
		t.Fatalf("DuplicateTokenEx: %v", err)
	}
	t.Cleanup(func() { _ = imp.Close() })
	return imp
}

func threadHasToken(t *testing.T) bool {
	t.Helper()
	var tok windows.Token
	err := windows.OpenThreadToken(windows.CurrentThread(), windows.TOKEN_QUERY, true, &tok)
	if err == nil {
		_ = tok.Close()
		return true
	}
	if errors.Is(err, windows.ERROR_NO_TOKEN) {
		return false
	}
	t.Fatalf("OpenThreadToken: %v", err)
	return false
}

func TestImpersonateWith_TokenOnlyInsideF(t *testing.T) {
	tok := selfImpersonationToken(t)
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	if threadHasToken(t) {
		t.Fatal("thread has a token before impersonateWith")
	}
	var inside bool
	err := impersonateWith(tok, func() error {
		inside = threadHasToken(t)
		return nil
	})
	if err != nil {
		t.Fatalf("impersonateWith = %v, want nil", err)
	}
	if !inside {
		t.Fatal("thread had no token inside f")
	}
	if threadHasToken(t) {
		t.Fatal("thread still has a token after impersonateWith")
	}
}

func TestImpersonateWith_RevertsOnPanic(t *testing.T) {
	tok := selfImpersonationToken(t)
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	func() {
		defer func() {
			if recover() == nil {
				t.Fatal("f did not panic")
			}
		}()
		_ = impersonateWith(tok, func() error { panic("boom") })
	}()
	if threadHasToken(t) {
		t.Fatal("thread still has a token after f panicked")
	}
}

func TestImpersonateWith_ReturnsFError(t *testing.T) {
	tok := selfImpersonationToken(t)
	sentinel := errors.New("sentinel")
	if err := impersonateWith(tok, func() error { return sentinel }); !errors.Is(err, sentinel) {
		t.Fatalf("impersonateWith = %v, want %v", err, sentinel)
	}
}

func TestDo_RunsOrRefuses(t *testing.T) {
	var ran bool
	err := Do(func() error {
		ran = true
		return nil
	})
	switch {
	case err == nil && ran:
		t.Logf("Do ran f (elevated=%v)", windows.GetCurrentProcessToken().IsElevated())
	case errors.Is(err, ErrNoDesktopUser) && !ran:
		t.Logf("Do refused: %v", err)
	default:
		t.Fatalf("Do = %v, ran = %v; want (nil, true) or (ErrNoDesktopUser, false)", err, ran)
	}
}
