//go:build windows

package deelevate

import (
	"context"
	"errors"
	"fmt"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

const tokenElevationTypeFull = 2

var errShellElevated = errors.New("shell runs as administrator")

func runDirect(ctx context.Context, exe string, args []string) (Result, error) {
	return runUnder(ctx, 0, nil, exe, args)
}

func runAsShell(ctx context.Context, exe string, args []string) (Result, error) {
	sh, err := openShell(windows.PROCESS_CREATE_PROCESS | windows.PROCESS_DUP_HANDLE)
	if err != nil {
		return Result{}, fmt.Errorf("%w: %w", ErrNoDesktopUser, err)
	}
	defer sh.close()
	same, err := sh.sameUser()
	if err != nil {
		return Result{}, fmt.Errorf("%w: %w", ErrNoDesktopUser, err)
	}
	if !same {
		return Result{}, ErrNoDesktopUser
	}
	kind, err := elevationType(sh.token)
	if err != nil {
		return Result{}, fmt.Errorf("%w: %w", ErrNoDesktopUser, err)
	}
	if kind == tokenElevationTypeFull {
		return Result{}, fmt.Errorf("%w: %w", ErrNoDesktopUser, errShellElevated)
	}
	env, err := sh.token.Environ(false)
	if err != nil {
		return Result{}, fmt.Errorf("deelevate: desktop user environment: %w", err)
	}
	return runUnder(ctx, sh.process, env, exe, args)
}

func elevationType(tok windows.Token) (uint32, error) {
	var kind, size uint32
	err := windows.GetTokenInformation(tok, windows.TokenElevationType, (*byte)(unsafe.Pointer(&kind)), uint32(unsafe.Sizeof(kind)), &size)
	if err != nil {
		return 0, fmt.Errorf("TokenElevationType: %w", err)
	}
	return kind, nil
}

func runUnder(ctx context.Context, parent windows.Handle, env []string, exe string, args []string) (Result, error) {
	cmd, err := newCommand(ctx, exe, args)
	if err != nil {
		return Result{}, err
	}
	cmd.Env = env
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: windows.CREATE_NO_WINDOW,
		ParentProcess: syscall.Handle(parent),
	}
	return collect(ctx, cmd)
}
