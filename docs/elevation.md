# Running as administrator

## Why the launcher is elevated

`build/windows/wails.exe.manifest` asks for `requireAdministrator`, for two
reasons:

- MapleStory.exe is itself `requireAdministrator`. A launcher that is
  already elevated starts it without a second UAC prompt, so there is one
  prompt per launcher run, at startup.
- Typing the SID and OTP into an open game window (`PostMessageW`, see
  [launch.md](launch.md)) and checking which file that window runs from
  (`ProcessImageFileMapping`, see
  [beanfun-login-protocol.md](beanfun-login-protocol.md#executable-trust))
  need an integrity level at least as high as the game's. Windows drops
  messages from a lower level (UIPI).

## Writes done as the desktop user

Anything the launcher writes into a folder or registry key the desktop user
controls goes through `deelevate.Do` (`internal/deelevate`), which runs the
write with the desktop user's token. If the user plants a junction or link
there, the write is limited to what the user could do anyway.

- The log file: `main.go`, see [logging.md](logging.md).
- `settings.json` and its corrupt-file backup: `internal/settings`.
- The toast icon and the `IconUri` registry value that points at it:
  `internal/notify`, which rewrites the value Wails set at startup.

`deelevate.Do` fails closed with `ErrNoDesktopUser` when there is no shell
window, when the shell runs as a different user, or when its token cannot
be read.

## Writes still done as administrator (accepted risk, #168)

Two sources of writes are code the launcher does not control, so
`deelevate.Do` cannot wrap them:

- **WebView2 user data folder**, `%APPDATA%\beanfun-launcher.exe`. Wails
  builds this path when no `WebviewUserDataPath` is set
  (`internal/webview2/pkg/edge/chromium.go` in Wails v3.1.0), and
  WebView2's own processes (`msedgewebview2.exe`) write it.
  Builds without `-tags production`, such as `task dev`, set it to
  `%APPDATA%\beanfun-launcher-dev` (`internal/webview2data`), so a dev run
  never shares the folder with an installed release. Production builds are
  unchanged.
- **Wails notification registry values** under `HKCU`
  (`pkg/services/notifications/notifications_windows.go` in Wails v3.1.0,
  and `wintoast/registry.go` in go-toast v2.0.3, which it calls):
  - Every startup writes
    `Software\Classes\CLSID\{GUID}\LocalServer32` = `"<exe>" %1`, and
    `DisplayName`, `CustomActivator` and `IconUri` under
    `Software\Classes\AppUserModelId\beanfun-launcher`. Only the first
    `CustomActivator` GUID is written just when missing.
  - Every shutdown writes the `Categories` value under
    `Software\beanfun-launcher\NotificationCategories`.

The worst case, not verified on Windows: a program running as the same
user, without admin rights, replaces the folder with a junction or the key
with a registry link before the launcher starts, and the elevated write
lands somewhere that program could not write itself.

This is accepted, for these reasons:

- The attacker must already be running code as the user. At that point it
  can typically read keystrokes, the screen and browser cookies without
  the launcher.
- What it gains is the step from the user to administrator. Microsoft
  treats UAC as defense in depth, not a security boundary, and does not
  service UAC bypasses
  ([Windows security servicing criteria](https://www.microsoft.com/en-us/msrc/windows-security-servicing-criteria)).
- The complete fix is the one Microsoft recommends: host WebView2 in a
  non-elevated process, and move the elevated work (starting the game,
  typing credentials, checking the window) into a separate elevated process
  ([WebView2 security](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/security)).
  That adds a second executable and an IPC channel that must itself resist
  same-user callers, which costs more than the step it protects.
- Moving the user data folder somewhere only administrators can write was
  rejected: WebView2's low-integrity processes must be able to write it,
  Microsoft says not to change its ACLs, and it was not tested on Windows.

Revisit this when one of these changes:

- Wails or WebView2 offers a way to make these writes as the desktop user.
- The launcher no longer needs to be elevated, for example if typing into
  the game window is dropped.
- A change adds another elevated write that `deelevate.Do` cannot wrap.

The research behind this decision is summarised on #168.
