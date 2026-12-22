//go:build !windows

package reminders

import "errors"

var ErrUnsupported = errors.New("reminders: only available on Windows")

func powershellPath() (string, error) {
	return "", ErrUnsupported
}

func explorerPath() (string, error) {
	return "", ErrUnsupported
}
