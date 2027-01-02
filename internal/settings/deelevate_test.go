package settings

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
)

func stubAsUser(t *testing.T, fn func(func() error) error) {
	t.Helper()
	orig := asUserFn
	t.Cleanup(func() { asUserFn = orig })
	asUserFn = fn
}

func refuseAsUser(func() error) error {
	return deelevate.ErrNoDesktopUser
}

func dirSnapshot(t *testing.T, dir string) map[string]string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("ReadDir: %v", err)
	}
	snap := make(map[string]string, len(entries))
	for _, e := range entries {
		snap[e.Name()] = readBytes(t, filepath.Join(dir, e.Name()))
	}
	return snap
}

func TestFile_Save_RefusedLeavesFolderUntouched(t *testing.T) {
	for _, tc := range saveCases() {
		t.Run(tc.name, func(t *testing.T) {
			stubAsUser(t, refuseAsUser)
			dir := t.TempDir()
			writeFile(t, filepath.Join(dir, "settings.json"), goodSettingsJSON)
			before := dirSnapshot(t, dir)

			if err := tc.save(NewFile(filepath.Join(dir, "settings.json"))); !errors.Is(err, deelevate.ErrNoDesktopUser) {
				t.Fatalf("%s() = %v, want ErrNoDesktopUser", tc.name, err)
			}
			if after := dirSnapshot(t, dir); !reflect.DeepEqual(after, before) {
				t.Fatalf("folder changed: before %v, after %v", before, after)
			}
		})
	}
}

func TestFile_Save_RefusedCreatesNoFolder(t *testing.T) {
	for _, tc := range saveCases() {
		t.Run(tc.name, func(t *testing.T) {
			stubAsUser(t, refuseAsUser)
			dir := filepath.Join(t.TempDir(), "beanfun-launcher")

			if err := tc.save(NewFile(filepath.Join(dir, "settings.json"))); !errors.Is(err, deelevate.ErrNoDesktopUser) {
				t.Fatalf("%s() = %v, want ErrNoDesktopUser", tc.name, err)
			}
			if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("settings folder stat = %v, want not exist", err)
			}
		})
	}
}

func TestFile_Save_RefusedKeepsCorruptFile(t *testing.T) {
	const bad = "{not json"
	for _, tc := range saveCases() {
		t.Run(tc.name, func(t *testing.T) {
			stubAsUser(t, refuseAsUser)
			dir := t.TempDir()
			path := filepath.Join(dir, "settings.json")
			writeFile(t, path, bad)
			f := NewFile(path)

			if err := tc.save(f); !errors.Is(err, deelevate.ErrNoDesktopUser) {
				t.Fatalf("%s() = %v, want ErrNoDesktopUser", tc.name, err)
			}
			if got := dirSnapshot(t, dir); !reflect.DeepEqual(got, map[string]string{"settings.json": bad}) {
				t.Fatalf("folder = %v, want only the corrupt settings.json", got)
			}
			if got := f.Status().BackupPath; got != "" {
				t.Fatalf("BackupPath = %q, want empty", got)
			}
		})
	}
}

func TestFile_Save_RunsWritesThroughAsUser(t *testing.T) {
	calls := 0
	stubAsUser(t, func(f func() error) error {
		calls++
		return f()
	})
	path := filepath.Join(t.TempDir(), "settings.json")
	writeFile(t, path, goodSettingsJSON)

	if err := NewFile(path).SaveGameExePath("/x/MapleStory.exe"); err != nil {
		t.Fatalf("SaveGameExePath = %v, want nil", err)
	}
	if calls < 1 {
		t.Fatalf("asUserFn calls = %d, want at least 1", calls)
	}
	if got, err := NewFile(path).LoadGameExePath(); err != nil || got != "/x/MapleStory.exe" {
		t.Fatalf("LoadGameExePath = %q (err %v), want /x/MapleStory.exe", got, err)
	}
}

func TestFile_Save_RefusedIsNotSaved(t *testing.T) {
	for _, start := range []string{goodSettingsJSON, "{not json"} {
		for _, tc := range saveCases() {
			t.Run(tc.name, func(t *testing.T) {
				stubAsUser(t, refuseAsUser)
				path := filepath.Join(t.TempDir(), "settings.json")
				writeFile(t, path, start)

				err := tc.save(NewFile(path))
				if !errors.Is(err, ErrNotSaved) || !errors.Is(err, deelevate.ErrNoDesktopUser) {
					t.Fatalf("%s() = %v, want ErrNotSaved wrapping ErrNoDesktopUser", tc.name, err)
				}
			})
		}
	}
}
