package deelevate

import (
	"context"
	"errors"
	"testing"
)

func TestRun_Dispatch(t *testing.T) {
	probeErr := errors.New("no shell window")
	tests := []struct {
		name    string
		probe   probeResult
		want    string
		wantErr []error
	}{
		{"not elevated", probeResult{}, "direct", nil},
		{"elevated same user", probeResult{elevated: true, shellFound: true, sameUser: true}, "shell", nil},
		{"elevated other user", probeResult{elevated: true, shellFound: true}, "", []error{ErrNoDesktopUser}},
		{"elevated no shell", probeResult{elevated: true, err: probeErr}, "", []error{ErrNoDesktopUser, probeErr}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			origProbe, origDirect, origShell := probeFn, runDirectFn, runAsShellFn
			t.Cleanup(func() { probeFn, runDirectFn, runAsShellFn = origProbe, origDirect, origShell })
			ran := ""
			probeFn = func() probeResult { return tc.probe }
			runDirectFn = func(context.Context, string, []string) (Result, error) {
				ran += "direct"
				return Result{ExitCode: 7}, nil
			}
			runAsShellFn = func(context.Context, string, []string) (Result, error) {
				ran += "shell"
				return Result{ExitCode: 7}, nil
			}
			got, err := Run(context.Background(), "/bin/x")
			if ran != tc.want {
				t.Fatalf("ran %q, want %q", ran, tc.want)
			}
			if tc.want != "" && (err != nil || got.ExitCode != 7) {
				t.Fatalf("Run = %+v, %v; want exit code 7, nil", got, err)
			}
			for _, want := range tc.wantErr {
				if !errors.Is(err, want) {
					t.Fatalf("Run = %v, want it to wrap %v", err, want)
				}
			}
		})
	}
}

func TestRunDirect_RejectsRelativeExe(t *testing.T) {
	if _, err := runDirect(context.Background(), "powershell.exe", nil); !errors.Is(err, errRelativeExe) {
		t.Fatalf("runDirect = %v, want %v", err, errRelativeExe)
	}
}
