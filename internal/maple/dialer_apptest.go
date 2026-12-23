//go:build apptest

package maple

import (
	"context"
	"time"
)

func Isolate(dial func(ctx context.Context, addr string) error) {
	dialerFn = dial
	statusInterval = 500 * time.Millisecond
	offlineConfirmDelay = 100 * time.Millisecond
}
