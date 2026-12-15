package settings

import (
	"os"
	"testing"
)

func TestMain(m *testing.M) {
	asUserFn = func(f func() error) error { return f() }
	os.Exit(m.Run())
}
