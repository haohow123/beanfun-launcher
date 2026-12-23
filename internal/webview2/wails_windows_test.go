package webview2

import (
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestRecognisesWhatWailsReportsWithoutARuntime(t *testing.T) {
	folderWithoutRuntime := application.WindowsOptions{WebviewBrowserPath: t.TempDir()}
	app := application.New(application.Options{Windows: folderWithoutRuntime})
	info := app.Env.Info().PlatformInfo
	if !IsRuntimeMissing(info) {
		t.Errorf("a missing runtime is not recognised: %v", info)
	}
}
