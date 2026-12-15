package deelevate

import (
	"errors"
	"testing"
)

func TestDecide(t *testing.T) {
	t.Parallel()
	tests := []struct {
		elevated, shellFound, sameUser bool
		want                           mode
	}{
		{false, false, false, modeDirect},
		{false, false, true, modeDirect},
		{false, true, false, modeDirect},
		{false, true, true, modeDirect},
		{true, false, false, modeRefuse},
		{true, false, true, modeRefuse},
		{true, true, false, modeRefuse},
		{true, true, true, modeImpersonate},
	}
	for _, tc := range tests {
		if got := decide(tc.elevated, tc.shellFound, tc.sameUser); got != tc.want {
			t.Errorf("decide(elevated=%v, shellFound=%v, sameUser=%v) = %v, want %v", tc.elevated, tc.shellFound, tc.sameUser, got, tc.want)
		}
	}
}

func TestDo_Dispatch(t *testing.T) {
	probeErr := errors.New("no shell window")
	tests := []struct {
		name            string
		probe           probeResult
		wantRan         bool
		wantImpersonate bool
		wantErr         []error
	}{
		{"not elevated", probeResult{}, true, false, nil},
		{"elevated same user", probeResult{elevated: true, shellFound: true, sameUser: true}, true, true, nil},
		{"elevated other user", probeResult{elevated: true, shellFound: true}, false, false, []error{ErrNoDesktopUser}},
		{"elevated no shell", probeResult{elevated: true, err: probeErr}, false, false, []error{ErrNoDesktopUser, probeErr}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			origProbe, origImpersonate := probeFn, impersonateFn
			t.Cleanup(func() { probeFn, impersonateFn = origProbe, origImpersonate })
			impersonated := false
			probeFn = func() probeResult { return tc.probe }
			impersonateFn = func(f func() error) error {
				impersonated = true
				return f()
			}
			ran := false
			err := Do(func() error {
				ran = true
				return nil
			})
			if ran != tc.wantRan || impersonated != tc.wantImpersonate {
				t.Fatalf("ran = %v, impersonated = %v; want %v, %v", ran, impersonated, tc.wantRan, tc.wantImpersonate)
			}
			if tc.wantErr == nil && err != nil {
				t.Fatalf("Do = %v, want nil", err)
			}
			for _, want := range tc.wantErr {
				if !errors.Is(err, want) {
					t.Fatalf("Do = %v, want it to wrap %v", err, want)
				}
			}
		})
	}
}
