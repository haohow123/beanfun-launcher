//go:build windows || darwin

package notify

import (
	"log/slog"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

type Window interface {
	Restore()
	Show() application.Window
	Focus()
}

func FocusOnDefaultAction(w Window) func(notifications.NotificationResult) {
	return func(r notifications.NotificationResult) {
		if r.Error != nil {
			slog.Warn("notify: toast activation failed", "err", r.Error)
			return
		}
		if r.Response.ActionIdentifier != notifications.DefaultActionIdentifier {
			return
		}
		w.Restore()
		w.Show()
		w.Focus()
	}
}
