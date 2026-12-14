//go:build !windows

package notify

import "errors"

var errToastUnsupported = errors.New("toast not supported on this platform")

func PushServerOnline(string) error {
	return errToastUnsupported
}
