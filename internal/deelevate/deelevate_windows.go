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

type shell struct {
	process windows.Handle
	token   windows.Token
}

func openShell(extraAccess uint32) (*shell, error) {
	hwnd := windows.GetShellWindow()
	if hwnd == 0 {
		return nil, errors.New("no shell window")
	}
	var pid uint32
	if _, err := windows.GetWindowThreadProcessId(hwnd, &pid); err != nil {
		return nil, fmt.Errorf("GetWindowThreadProcessId: %w", err)
	}
	proc, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION|extraAccess, false, pid)
	if err != nil {
		return nil, fmt.Errorf("OpenProcess: %w", err)
	}
	var tok windows.Token
	if err := windows.OpenProcessToken(proc, windows.TOKEN_QUERY|windows.TOKEN_DUPLICATE, &tok); err != nil {
		_ = windows.CloseHandle(proc)
		return nil, fmt.Errorf("OpenProcessToken: %w", err)
	}
	return &shell{process: proc, token: tok}, nil
}

func (s *shell) close() {
	_ = s.token.Close()
	_ = windows.CloseHandle(s.process)
}

func (s *shell) sameUser() (bool, error) {
	shellUser, err := s.token.GetTokenUser()
	if err != nil {
		return false, fmt.Errorf("shell GetTokenUser: %w", err)
	}
	selfUser, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return false, fmt.Errorf("self GetTokenUser: %w", err)
	}
	return shellUser.User.Sid.Equals(selfUser.User.Sid), nil
}

func findDesktopToken() (windows.Token, bool, error) {
	sh, err := openShell(0)
	if err != nil {
		return 0, false, err
	}
	defer sh.close()
	same, err := sh.sameUser()
	if err != nil || !same {
		return 0, false, err
	}
	var imp windows.Token
	if err := windows.DuplicateTokenEx(sh.token, windows.TOKEN_IMPERSONATE|windows.TOKEN_QUERY, nil, windows.SecurityImpersonation, windows.TokenImpersonation, &imp); err != nil {
		return 0, false, fmt.Errorf("DuplicateTokenEx: %w", err)
	}
	return imp, true, nil
}
