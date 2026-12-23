//go:build apptest

package maple

import "context"

func ReplaceDialer(dial func(ctx context.Context, addr string) error) { dialerFn = dial }
