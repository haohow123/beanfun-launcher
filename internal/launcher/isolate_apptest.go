//go:build apptest

package launcher

import (
	"context"
	"errors"
)

func Isolate(report func(string), started func(path string, args []string)) {
	readGameExeFromRegistryFn = func() (string, bool) { return "", false }
	findGameWindowFn = func() uintptr { return 0 }
	verifyGameSignatureFn = func(string) signatureVerdict { return signatureVerdict{OK: true} }
	spawnFn = func(_ context.Context, path string, args []string) error {
		started(path, args)
		return nil
	}
	injectFn = func(uintptr, []byte, []byte) error {
		report("typing into a game window")
		return errors.New("apptest: no game window")
	}
}
