package launcher

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/haohow123/beanfun-launcher/internal/bgtask"
	"github.com/haohow123/beanfun-launcher/internal/settings"
)

func settingsFileWithGamePath(t *testing.T, gamePath string) (*settings.File, string) {
	t.Helper()
	b, err := json.Marshal(map[string]string{"gameExePath": gamePath})
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "settings.json")
	if err := os.WriteFile(path, b, 0o600); err != nil {
		t.Fatal(err)
	}
	return settings.NewFile(path), path
}

func replaceWithFolderSoReadsFail(t *testing.T, path string) {
	t.Helper()
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(path, 0o700); err != nil {
		t.Fatal(err)
	}
}

func TestLauncherService_SettingsUnreadable_KeepsChosenGame(t *testing.T) {
	withEnv(t, gameExeEnvVar, "")
	chosen, detected := withLocalGameExe(t), withLocalGameExe(t)
	withFakeRegistry(t, detected, true)
	file, path := settingsFileWithGamePath(t, chosen)
	svc := NewLauncherService(withLoggedInSession(), bgtask.New(), file)
	if info, err := svc.GamePath(); err != nil || info.Effective != chosen {
		t.Fatalf("Effective = %q (err %v) before the lock, want %q", info.Effective, err, chosen)
	}
	replaceWithFolderSoReadsFail(t, path)

	if info, err := svc.GamePath(); err != nil || info.Effective != chosen || info.Source != GamePathSetting {
		t.Errorf("GamePath() = %q from %q (err %v), want chosen %q", info.Effective, info.Source, err, chosen)
	}
	if got, _, gameErr := svc.resolveCheckedGameExe(); gameErr != nil || got != chosen {
		t.Errorf("launch would use %q (err %v), want chosen %q", got, gameErr, chosen)
	}
}

func TestLauncherService_SettingsNeverRead_DoesNotLaunchDetectedGame(t *testing.T) {
	withEnv(t, gameExeEnvVar, "")
	chosen, detected := withLocalGameExe(t), withLocalGameExe(t)
	withFakeRegistry(t, detected, true)
	file, path := settingsFileWithGamePath(t, chosen)
	replaceWithFolderSoReadsFail(t, path)
	fake := withFakeSpawn(t)
	svc := NewLauncherService(withLoggedInSession(), bgtask.New(), file)

	if err := svc.SpawnGameClean(); !errors.Is(err, settings.ErrUnreadable) || fake.called {
		t.Errorf("SpawnGameClean() = %v, spawned %v at %q; want ErrUnreadable and no spawn", err, fake.called, fake.lastPath)
	}
	if info, err := svc.GamePath(); !errors.Is(err, settings.ErrUnreadable) {
		t.Errorf("GamePath() = %+v, %v; want ErrUnreadable", info, err)
	}
	if check, err := svc.TestGamePath(""); !errors.Is(err, settings.ErrUnreadable) {
		t.Errorf("TestGamePath(\"\") = %+v, %v; want ErrUnreadable", check, err)
	}
}

func TestLauncherService_SettingsNeverRead_EnvPathStillLaunches(t *testing.T) {
	chosen := withLocalGameExe(t)
	withEnv(t, gameExeEnvVar, chosen)
	file, path := settingsFileWithGamePath(t, chosen)
	replaceWithFolderSoReadsFail(t, path)
	svc := NewLauncherService(withLoggedInSession(), bgtask.New(), file)

	if got, _, gameErr := svc.resolveCheckedGameExe(); gameErr != nil || got != chosen {
		t.Errorf("launch would use %q (err %v), want env path %q", got, gameErr, chosen)
	}
}
