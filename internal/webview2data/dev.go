//go:build !production

package webview2data

import (
	"os"
	"path/filepath"
)

func Path() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "beanfun-launcher-dev")
}
