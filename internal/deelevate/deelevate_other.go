//go:build !windows

package deelevate

func probe() probeResult {
	return probeResult{}
}

func impersonate(f func() error) error {
	return f()
}
