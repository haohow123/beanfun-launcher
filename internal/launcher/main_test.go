package launcher

import "testing"

func TestMain(m *testing.M) {
	findGameWindowFn = func() uintptr { return 0 }
	readGameExeFromRegistryFn = func() (string, bool) { return "", false }
	m.Run()
}
