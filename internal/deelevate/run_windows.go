//go:build windows

package deelevate

import (
	"context"
	"fmt"
	"syscall"

	"golang.org/x/sys/windows"
)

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
	env, err := sh.token.Environ(false)
	if err != nil {
		return Result{}, fmt.Errorf("deelevate: desktop user environment: %w", err)
	}
	return runUnder(ctx, sh.process, env, exe, args)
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
