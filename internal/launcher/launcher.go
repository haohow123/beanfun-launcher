// Package launcher spawns the Beanfun game executable with a fresh
// OTP. The Wails-bound LauncherService glues the Beanfun OTP flow
// (internal/beanfun) to the platform-specific process creation.
//
// Win32 spawn lives in launcher_windows.go via CreateProcessW. The
// macOS build uses a stub that returns ErrPlatformUnsupported so the
// dev box can still compile and run unit tests; production binaries
// only target Windows.
package launcher

import (
	"context"
	"fmt"
)

// spawnFn is the platform-specific process-spawn function, set in
// launcher_{windows,other}.go. A test can override this var to record
// arguments without touching the real OS.
var spawnFn func(ctx context.Context, path string, args []string) error

// LauncherError signals a launch-time failure. Wrapped errors carry
// the underlying cause (e.g. syscall errno).
type LauncherError struct {
	Kind  LauncherErrorKind
	Msg   string
	Cause error
}

func (e *LauncherError) Error() string {
	if e.Cause != nil {
		return fmt.Sprintf("launcher: %s: %v", e.Msg, e.Cause)
	}
	return fmt.Sprintf("launcher: %s", e.Msg)
}

func (e *LauncherError) Unwrap() error { return e.Cause }

// LauncherErrorKind classifies the launch-time failure for frontend
// dispatch (different copy per kind).
type LauncherErrorKind int

const (
	KindUnknown LauncherErrorKind = iota
	KindPlatformUnsupported
	KindGameExeMissing
	KindGamePathInvalid
	KindSpawnFailed
)

// ErrPlatformUnsupported is returned by the non-Windows stub: the
// macOS dev binary will not spawn Windows game executables.
func ErrPlatformUnsupported() *LauncherError {
	return &LauncherError{Kind: KindPlatformUnsupported, Msg: "game launch is only supported on Windows"}
}

// ErrNoGamePath is returned when resolveGameExe found no candidate at all:
// no BEANFUN_GAME_EXE override, no settings-page path, no registry hit.
func ErrNoGamePath() *LauncherError {
	return &LauncherError{Kind: KindGameExeMissing, Msg: problemNoGamePath}
}

func ErrSavedGamePathUnknown(cause error) *LauncherError {
	return &LauncherError{Kind: KindGameExeMissing, Msg: "saved game path unknown", Cause: cause}
}

// ErrGameExeMissing is returned when a resolved game path doesn't exist on
// disk, with the source visible to the caller via GamePathInfo.Source.
func ErrGameExeMissing() *LauncherError {
	return &LauncherError{Kind: KindGameExeMissing, Msg: problemExeMissing}
}

// ErrUntrustedGameWindow is returned when the window about to receive credentials does not belong to the signed game.
func ErrUntrustedGameWindow() *LauncherError {
	return &LauncherError{Kind: KindSpawnFailed, Msg: "game window is not the signed game"}
}

// ErrGameWindowUnreadable is returned when the game window's owning process cannot be inspected.
func ErrGameWindowUnreadable() *LauncherError {
	return &LauncherError{Kind: KindSpawnFailed, Msg: "cannot inspect the game window's process"}
}

// ErrGameExeUnsigned is returned when the game executable lacks a valid NEXON signature.
func ErrGameExeUnsigned() *LauncherError {
	return &LauncherError{Kind: KindGamePathInvalid, Msg: problemUnsigned}
}

// ErrGamePathNotLocal is returned when the resolved game path fails the
// local-path rule (a UNC share or mapped network drive).
func ErrGamePathNotLocal() *LauncherError {
	return &LauncherError{Kind: KindGamePathInvalid, Msg: problemNotLocalFile}
}

// ErrGamePathNotAFile is returned when the resolved game path is a
// directory or a symlink rather than a regular file.
func ErrGamePathNotAFile() *LauncherError {
	return &LauncherError{Kind: KindGamePathInvalid, Msg: problemNotAFile}
}

// ErrGamePathNotExe is returned when the resolved game path's extension isn't .exe.
func ErrGamePathNotExe() *LauncherError {
	return &LauncherError{Kind: KindGamePathInvalid, Msg: problemNotExe}
}

// ErrSpawnFailed wraps a CreateProcessW failure with the syscall
// error.
func ErrSpawnFailed(cause error) *LauncherError {
	return &LauncherError{Kind: KindSpawnFailed, Msg: "failed to spawn game process", Cause: cause}
}
