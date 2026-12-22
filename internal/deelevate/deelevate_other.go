//go:build !windows

package deelevate

import "context"

func probe() probeResult {
	return probeResult{}
}

func impersonate(f func() error) error {
	return f()
}

func runDirect(ctx context.Context, exe string, args []string) (Result, error) {
	cmd, err := newCommand(ctx, exe, args)
	if err != nil {
		return Result{}, err
	}
	return collect(ctx, cmd)
}

func runAsShell(ctx context.Context, exe string, args []string) (Result, error) {
	return runDirect(ctx, exe, args)
}
