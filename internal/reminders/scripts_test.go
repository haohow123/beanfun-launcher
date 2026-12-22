package reminders

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"

	module "github.com/haohow123/windows-discord-reminders"
)

func runAsSelf(t *testing.T) {
	t.Helper()
	orig := asUserFn
	asUserFn = func(f func() error) error { return f() }
	t.Cleanup(func() { asUserFn = orig })
}

func TestSyncScripts_WritesEmbeddedBytes(t *testing.T) {
	runAsSelf(t)
	dir := filepath.Join(t.TempDir(), "beanfun-launcher", "reminders")
	updated, err := SyncScripts(dir)
	if err != nil {
		t.Fatalf("SyncScripts: %v", err)
	}
	if !slices.Equal(updated, scriptNames) {
		t.Fatalf("updated = %v, want %v", updated, scriptNames)
	}
	for _, name := range scriptNames {
		got, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			t.Fatalf("ReadFile: %v", err)
		}
		want, err := module.Scripts.ReadFile(name)
		if err != nil {
			t.Fatalf("embedded %s: %v", name, err)
		}
		if !bytes.Equal(got, want) {
			t.Errorf("%s differs from the embedded script", name)
		}
		if !bytes.HasPrefix(got, []byte("\xEF\xBB\xBF")) || !bytes.Contains(got, []byte("\r\n")) {
			t.Errorf("%s lost its BOM or CRLF line endings", name)
		}
	}
}

func TestSyncScripts_ListsEveryEmbeddedScript(t *testing.T) {
	entries, err := module.Scripts.ReadDir(".")
	if err != nil {
		t.Fatalf("ReadDir: %v", err)
	}
	var embedded []string
	for _, e := range entries {
		embedded = append(embedded, e.Name())
	}
	want := slices.Sorted(slices.Values(scriptNames))
	if !slices.Equal(embedded, want) {
		t.Fatalf("module embeds %v, scriptNames has %v", embedded, want)
	}
}

func TestSyncScripts_ReplacesOnlyWhatChanged(t *testing.T) {
	runAsSelf(t)
	dir := t.TempDir()
	if _, err := SyncScripts(dir); err != nil {
		t.Fatalf("SyncScripts: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, sendScript), []byte("changed"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(dir, libScript)); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "snapshot.json"), []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	updated, err := SyncScripts(dir)
	if err != nil {
		t.Fatalf("SyncScripts: %v", err)
	}
	if want := []string{libScript, sendScript}; !slices.Equal(updated, want) {
		t.Fatalf("updated = %v, want %v", updated, want)
	}
	updated, err = SyncScripts(dir)
	if err != nil || len(updated) != 0 {
		t.Fatalf("second SyncScripts = %v, %v; want nothing to do", updated, err)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != len(scriptNames)+1 {
		t.Fatalf("folder has %d entries, want the scripts and snapshot.json only", len(entries))
	}
}

func TestSyncScripts_WritesNothingWithoutDesktopUser(t *testing.T) {
	refused := errors.New("refused")
	orig := asUserFn
	asUserFn = func(func() error) error { return refused }
	t.Cleanup(func() { asUserFn = orig })
	dir := filepath.Join(t.TempDir(), "reminders")
	if _, err := SyncScripts(dir); !errors.Is(err, refused) {
		t.Fatalf("SyncScripts = %v, want %v", err, refused)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("Stat = %v, want the folder not to exist", err)
	}
}
