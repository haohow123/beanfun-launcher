//go:build !windows

package main

// shortcut: macOS is dev-only, so it always starts light; read the system setting if it ever ships.
func systemPrefersDark() bool { return false }
