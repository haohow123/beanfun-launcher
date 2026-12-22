package reminders

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
	module "github.com/haohow123/windows-discord-reminders"
)

const (
	installScript   = "install.ps1"
	uninstallScript = "uninstall.ps1"
	sendScript      = "send.ps1"
	libScript       = "lib.ps1"
)

var scriptNames = []string{libScript, installScript, uninstallScript, sendScript}

var asUserFn = deelevate.Do

func DefaultDir() (string, error) {
	cache, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(cache, "beanfun-launcher", "reminders"), nil
}

func SyncScripts(dir string) (updated []string, err error) {
	return syncScripts(dir, module.Scripts)
}

func syncScripts(dir string, src fs.FS) (updated []string, err error) {
	err = asUserFn(func() error {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return err
		}
		for _, name := range scriptNames {
			want, err := fs.ReadFile(src, name)
			if err != nil {
				return err
			}
			path := filepath.Join(dir, name)
			have, err := os.ReadFile(path)
			if err == nil && bytes.Equal(have, want) {
				continue
			}
			if err != nil && !errors.Is(err, fs.ErrNotExist) {
				return err
			}
			if err := replaceFile(path, want); err != nil {
				return err
			}
			updated = append(updated, name)
		}
		return nil
	})
	if len(updated) > 0 {
		slog.Info("reminders: scripts written", "dir", dir, "files", updated)
	}
	if err != nil {
		return updated, fmt.Errorf("reminders: write scripts: %w", err)
	}
	return updated, nil
}

func replaceFile(path string, content []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+"-*.tmp")
	if err != nil {
		return err
	}
	_, err = tmp.Write(content)
	if err == nil {
		err = tmp.Sync()
	}
	err = errors.Join(err, tmp.Close())
	if err == nil {
		err = os.Rename(tmp.Name(), path)
	}
	if err != nil {
		_ = os.Remove(tmp.Name())
	}
	return err
}
