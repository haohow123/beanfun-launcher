//go:build windows

package notify

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"log/slog"
	"os"
	"path/filepath"

	toast "git.sr.ht/~jackmordaunt/go-toast/v2"
	"git.sr.ht/~jackmordaunt/go-toast/v2/tmpl"
	"git.sr.ht/~jackmordaunt/go-toast/v2/wintoast"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
	"github.com/wailsapp/wails/v3/pkg/w32"
	"golang.org/x/sys/windows/registry"
)

const (
	serverOnlineID    = "maple-server-online"
	serverOnlineTitle = "新楓之谷 MapleStory"
	serverOnlineBody  = "伺服器已開啟"

	iconDirName  = "beanfun-launcher"
	iconFileName = "toast-icon.png"
	aumidKeyPath = `SOFTWARE\Classes\AppUserModelId\`
)

var (
	pushFn     = func(appID, xml string) error { return wintoast.Push(appID, xml) }
	saveIconFn = saveExeIcon
	cacheDirFn = os.UserCacheDir
)

func PushServerOnline(appName string) error {
	saveIcon(appName)
	opts := notifications.NotificationOptions{ID: serverOnlineID, Title: serverOnlineTitle, Body: serverOnlineBody}
	args, err := encodeActivation(opts)
	if err != nil {
		return err
	}
	n := toast.Notification{
		Title:               opts.Title,
		Body:                opts.Body,
		ActivationType:      toast.Foreground,
		ActivationArguments: args,
		Duration:            toast.Short,
		Audio:               toast.Silent,
	}
	var xml bytes.Buffer
	if err := tmpl.XMLTemplate.Execute(&xml, &n); err != nil {
		return err
	}
	return pushFn(appName, xml.String())
}

func encodeActivation(opts notifications.NotificationOptions) (string, error) {
	b, err := json.Marshal(notifications.NotificationPayload{Action: notifications.DefaultActionIdentifier, Options: opts})
	if err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(b), nil
}

func saveIcon(appName string) {
	path, err := iconPath()
	if err != nil {
		slog.Warn("notify: toast icon path", "err", err)
		return
	}
	if err := saveIconFn(path); err != nil {
		slog.Warn("notify: save toast icon", "err", err)
		return
	}
	if err := setIconURI(appName, path); err != nil {
		slog.Warn("notify: set IconUri", "err", err)
	}
}

func iconPath() (string, error) {
	cache, err := cacheDirFn()
	if err != nil {
		return "", err
	}
	dir := filepath.Join(cache, iconDirName)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	return filepath.Join(dir, iconFileName), nil
}

func setIconURI(appName, path string) error {
	key, _, err := registry.CreateKey(registry.CURRENT_USER, aumidKeyPath+appName, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer func() { _ = key.Close() }()
	return key.SetStringValue("IconUri", path)
}

func saveExeIcon(path string) error {
	icon, err := application.NewIconFromResource(w32.GetModuleHandle(""), 3)
	if err != nil {
		return err
	}
	return w32.SaveHIconAsPNG(icon, path)
}
