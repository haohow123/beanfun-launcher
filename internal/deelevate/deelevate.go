package deelevate

import (
	"context"
	"errors"
	"fmt"
)

var ErrNoDesktopUser = errors.New("deelevate: no desktop user to write as")

var (
	probeFn       = probe
	impersonateFn = impersonate
	runDirectFn   = runDirect
	runAsShellFn  = runAsShell
)

type Result struct {
	Stdout   []byte
	ExitCode int
}

type mode int

const (
	modeDirect mode = iota
	modeImpersonate
	modeRefuse
)

type probeResult struct {
	elevated, shellFound, sameUser bool
	err                            error
}

func decide(elevated, shellFound, sameUser bool) mode {
	if !elevated {
		return modeDirect
	}
	if !shellFound || !sameUser {
		return modeRefuse
	}
	return modeImpersonate
}

func Do(f func() error) error {
	p := probeFn()
	switch decide(p.elevated, p.shellFound, p.sameUser) {
	case modeDirect:
		return f()
	case modeRefuse:
		return refusal(p)
	}
	return impersonateFn(f)
}

func Run(ctx context.Context, exe string, args ...string) (Result, error) {
	p := probeFn()
	switch decide(p.elevated, p.shellFound, p.sameUser) {
	case modeDirect:
		return runDirectFn(ctx, exe, args)
	case modeRefuse:
		return Result{}, refusal(p)
	}
	return runAsShellFn(ctx, exe, args)
}

func refusal(p probeResult) error {
	if p.err != nil {
		return fmt.Errorf("%w: %w", ErrNoDesktopUser, p.err)
	}
	return ErrNoDesktopUser
}
