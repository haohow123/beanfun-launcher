//go:build windows

package deelevate

import (
	"errors"
	"fmt"
	"runtime"
	"sync"

	"golang.org/x/sys/windows"
)

var (
	mu      sync.Mutex
	desktop windows.Token
)

func probe() probeResult {
	if !windows.GetCurrentProcessToken().IsElevated() {
		return probeResult{}
	}
	mu.Lock()
	defer mu.Unlock()
	if desktop != 0 {
		return probeResult{elevated: true, shellFound: true, sameUser: true}
	}
	tok, same, err := findDesktopToken()
	if err != nil {
		return probeResult{elevated: true, err: err}
	}
	if same {
		desktop = tok
	}
	return probeResult{elevated: true, shellFound: true, sameUser: same}
}

func impersonate(f func() error) error {
	mu.Lock()
	tok := desktop
	mu.Unlock()
	return impersonateWith(tok, f)
}

func impersonateWith(tok windows.Token, f func() error) (err error) {
	runtime.LockOSThread()
	if err := windows.SetThreadToken(nil, tok); err != nil {
		runtime.UnlockOSThread()
		return fmt.Errorf("deelevate: SetThreadToken: %w", err)
	}
	defer func() {
		if rerr := windows.RevertToSelf(); rerr != nil {
			err = errors.Join(err, fmt.Errorf("deelevate: RevertToSelf: %w", rerr))
			return
		}
		runtime.UnlockOSThread()
	}()
	return f()
}

func findDesktopToken() (windows.Token, bool, error) {
	hwnd := windows.GetShellWindow()
	if hwnd == 0 {
		return 0, false, errors.New("no shell window")
	}
	var pid uint32
	if _, err := windows.GetWindowThreadProcessId(hwnd, &pid); err != nil {
		return 0, false, fmt.Errorf("GetWindowThreadProcessId: %w", err)
	}
	proc, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return 0, false, fmt.Errorf("OpenProcess: %w", err)
	}
	defer func() { _ = windows.CloseHandle(proc) }()
	var shellTok windows.Token
	if err := windows.OpenProcessToken(proc, windows.TOKEN_QUERY|windows.TOKEN_DUPLICATE, &shellTok); err != nil {
		return 0, false, fmt.Errorf("OpenProcessToken: %w", err)
	}
	defer func() { _ = shellTok.Close() }()
	shellUser, err := shellTok.GetTokenUser()
	if err != nil {
		return 0, false, fmt.Errorf("shell GetTokenUser: %w", err)
	}
	selfUser, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return 0, false, fmt.Errorf("self GetTokenUser: %w", err)
	}
	if !shellUser.User.Sid.Equals(selfUser.User.Sid) {
		return 0, false, nil
	}
	var imp windows.Token
	if err := windows.DuplicateTokenEx(shellTok, windows.TOKEN_IMPERSONATE|windows.TOKEN_QUERY, nil, windows.SecurityImpersonation, windows.TokenImpersonation, &imp); err != nil {
		return 0, false, fmt.Errorf("DuplicateTokenEx: %w", err)
	}
	return imp, true, nil
}
