package diag

import "log/slog"

func BoundMethodError(err error) []byte {
	slog.Warn("bound method error", "err", scrubbed(err))
	return nil
}
