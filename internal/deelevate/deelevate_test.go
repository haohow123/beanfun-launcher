package deelevate

import "testing"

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
