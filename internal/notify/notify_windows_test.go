//go:build windows

package notify

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/services/notifications"
	"golang.org/x/sys/windows/registry"
)

type pushCall struct {
	appID string
	xml   string
}

func stubSeams(t *testing.T) (cache string, saved *[]string, pushed *[]pushCall) {
	t.Helper()
	origPush, origSave, origCache := pushFn, saveIconFn, cacheDirFn
	t.Cleanup(func() { pushFn, saveIconFn, cacheDirFn = origPush, origSave, origCache })

	cache = t.TempDir()
	saved = &[]string{}
	pushed = &[]pushCall{}
	cacheDirFn = func() (string, error) { return cache, nil }
	saveIconFn = func(path string) error {
		*saved = append(*saved, path)
		return os.WriteFile(path, []byte("png"), 0o600)
	}
	pushFn = func(appID, xml string) error {
		*pushed = append(*pushed, pushCall{appID, xml})
		return nil
	}
	return cache, saved, pushed
}

func testAppName(t *testing.T) string {
	t.Helper()
	name := "beanfun-launcher-test-" + strings.ReplaceAll(t.Name(), "/", "-")
	t.Cleanup(func() { _ = registry.DeleteKey(registry.CURRENT_USER, aumidKeyPath+name) })
	return name
}

func setRegistryIconURI(t *testing.T, appName, value string) {
	t.Helper()
	key, _, err := registry.CreateKey(registry.CURRENT_USER, aumidKeyPath+appName, registry.SET_VALUE)
	if err != nil {
		t.Fatalf("create AUMID key: %v", err)
	}
	defer func() { _ = key.Close() }()
	if err := key.SetStringValue("IconUri", value); err != nil {
		t.Fatalf("set IconUri: %v", err)
	}
}

func registryIconURI(t *testing.T, appName string) string {
	t.Helper()
	key, err := registry.OpenKey(registry.CURRENT_USER, aumidKeyPath+appName, registry.QUERY_VALUE)
	if err != nil {
		t.Fatalf("open AUMID key: %v", err)
	}
	defer func() { _ = key.Close() }()
	v, _, err := key.GetStringValue("IconUri")
	if err != nil {
		t.Fatalf("read IconUri: %v", err)
	}
	return v
}

func TestPushServerOnline_IgnoresTamperedIconURI(t *testing.T) {
	cache, saved, _ := stubSeams(t)
	appName := testAppName(t)
	elsewhere := filepath.Join(t.TempDir(), "elsewhere.png")
	setRegistryIconURI(t, appName, elsewhere)

	if err := PushServerOnline(appName); err != nil {
		t.Fatalf("PushServerOnline: %v", err)
	}

	want := filepath.Join(cache, "beanfun-launcher", "toast-icon.png")
	if len(*saved) != 1 || (*saved)[0] != want {
		t.Fatalf("icon written to %v, want [%s]", *saved, want)
	}
	if _, err := os.Stat(elsewhere); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("tampered IconUri path was written: stat err = %v", err)
	}
	if got := registryIconURI(t, appName); got != want {
		t.Fatalf("IconUri = %q, want %q", got, want)
	}
}

func TestPushServerOnline_SetsIconURIWhenMissing(t *testing.T) {
	cache, _, _ := stubSeams(t)
	appName := testAppName(t)

	if err := PushServerOnline(appName); err != nil {
		t.Fatalf("PushServerOnline: %v", err)
	}

	want := filepath.Join(cache, "beanfun-launcher", "toast-icon.png")
	if got := registryIconURI(t, appName); got != want {
		t.Fatalf("IconUri = %q, want %q", got, want)
	}
}

func TestPushServerOnline_PushesSilentToastWithActivation(t *testing.T) {
	_, _, pushed := stubSeams(t)
	appName := testAppName(t)

	if err := PushServerOnline(appName); err != nil {
		t.Fatalf("PushServerOnline: %v", err)
	}
	if len(*pushed) != 1 {
		t.Fatalf("pushed %d toasts, want 1", len(*pushed))
	}
	call := (*pushed)[0]
	if call.appID != appName {
		t.Fatalf("appID = %q, want %q", call.appID, appName)
	}
	for _, want := range []string{
		"<![CDATA[新楓之谷 MapleStory]]>",
		"<![CDATA[伺服器已開啟]]>",
		`<audio silent="true" />`,
		`activationType="foreground"`,
		`duration="short"`,
	} {
		if !strings.Contains(call.xml, want) {
			t.Errorf("toast XML missing %q:\n%s", want, call.xml)
		}
	}

	launch := between(t, call.xml, `launch="`, `"`)
	raw, err := base64.StdEncoding.DecodeString(launch)
	if err != nil {
		t.Fatalf("decode launch args: %v", err)
	}
	var payload notifications.NotificationPayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		t.Fatalf("unmarshal launch args: %v", err)
	}
	if payload.Action != notifications.DefaultActionIdentifier || payload.Options.ID != "maple-server-online" {
		t.Fatalf("launch payload = %+v", payload)
	}
}

func TestNotifySource_HasNoPowerShellFallback(t *testing.T) {
	src, err := os.ReadFile("notify_windows.go")
	if err != nil {
		t.Fatalf("read source: %v", err)
	}
	for _, forbidden := range []string{"Powershell", ".Push()"} {
		if strings.Contains(string(src), forbidden) {
			t.Errorf("notify_windows.go contains %q", forbidden)
		}
	}
}

func between(t *testing.T, s, start, end string) string {
	t.Helper()
	i := strings.Index(s, start)
	if i < 0 {
		t.Fatalf("%q not found", start)
	}
	s = s[i+len(start):]
	j := strings.Index(s, end)
	if j < 0 {
		t.Fatalf("%q not found after %q", end, start)
	}
	return s[:j]
}
