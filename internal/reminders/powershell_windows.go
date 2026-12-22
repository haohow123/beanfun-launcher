//go:build windows

package reminders

import (
	"fmt"
	"path/filepath"

	"golang.org/x/sys/windows"
)

func powershellPath() (string, error) {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return "", fmt.Errorf("reminders: system directory: %w", err)
	}
	return filepath.Join(system, "WindowsPowerShell", "v1.0", "powershell.exe"), nil
}

func explorerPath() (string, error) {
	dir, err := windows.GetSystemWindowsDirectory()
	if err != nil {
		return "", fmt.Errorf("reminders: windows directory: %w", err)
	}
	return filepath.Join(dir, "explorer.exe"), nil
}
