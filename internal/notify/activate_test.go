//go:build windows || darwin

package notify

import (
	"errors"
	"slices"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

type fakeWindow struct{ calls []string }

func (f *fakeWindow) Restore() { f.calls = append(f.calls, "restore") }
func (f *fakeWindow) Show() application.Window {
	f.calls = append(f.calls, "show")
	return nil
}
func (f *fakeWindow) Focus() { f.calls = append(f.calls, "focus") }

func TestFocusOnDefaultAction(t *testing.T) {
	tests := []struct {
		name   string
		result notifications.NotificationResult
		want   []string
	}{
		{
			name:   "default action brings the window to the front",
			result: notifications.NotificationResult{Response: notifications.NotificationResponse{ActionIdentifier: notifications.DefaultActionIdentifier}},
			want:   []string{"restore", "show", "focus"},
		},
		{
			name:   "other action is ignored",
			result: notifications.NotificationResult{Response: notifications.NotificationResponse{ActionIdentifier: "DISMISS"}},
		},
		{
			name:   "empty action is ignored",
			result: notifications.NotificationResult{},
		},
		{
			name: "error result is ignored",
			result: notifications.NotificationResult{
				Response: notifications.NotificationResponse{ActionIdentifier: notifications.DefaultActionIdentifier},
				Error:    errors.New("bad payload"),
			},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := &fakeWindow{}
			FocusOnDefaultAction(w)(tt.result)
			if !slices.Equal(w.calls, tt.want) {
				t.Fatalf("calls = %v, want %v", w.calls, tt.want)
			}
		})
	}
}
