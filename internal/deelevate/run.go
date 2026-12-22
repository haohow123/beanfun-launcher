package deelevate

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os/exec"
	"path/filepath"
	"time"
)

const pipeGrace = 5 * time.Second

var errRelativeExe = errors.New("deelevate: executable path is not absolute")

func newCommand(ctx context.Context, exe string, args []string) (*exec.Cmd, error) {
	if !filepath.IsAbs(exe) {
		return nil, fmt.Errorf("%w: %s", errRelativeExe, exe)
	}
	cmd := exec.CommandContext(ctx, exe, args...)
	cmd.Dir = filepath.Dir(exe)
	cmd.WaitDelay = pipeGrace
	return cmd, nil
}

func collect(ctx context.Context, cmd *exec.Cmd) (Result, error) {
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	err := cmd.Run()
	if ctxErr := ctx.Err(); ctxErr != nil && err != nil {
		return Result{}, fmt.Errorf("deelevate: run %s: %w", filepath.Base(cmd.Path), ctxErr)
	}
	var exit *exec.ExitError
	if err != nil && !errors.As(err, &exit) {
		return Result{}, fmt.Errorf("deelevate: run %s: %w", filepath.Base(cmd.Path), err)
	}
	return Result{Stdout: stdout.Bytes(), ExitCode: cmd.ProcessState.ExitCode()}, nil
}
