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
- The reminder scripts: `internal/reminders`, see
  [reminders.md](reminders.md).
- The toast icon and the `IconUri` registry value that points at it:
  `internal/notify`, which rewrites the value Wails set at startup.

`deelevate.Do` fails closed with `ErrNoDesktopUser` when there is no shell
window, when the shell runs as a different user, or when its token cannot
be read.

## Processes started as the desktop user

`deelevate.Run` starts a program with the desktop user's rights instead of
the launcher's, for work that needs no administrator. The game is not
started this way. The Discord reminder scripts are
([reminders.md](reminders.md)): they sit in a folder the user can write, so
running them elevated would let anything that replaces a script become
administrator.

- The new process gets the shell (Explorer) as its parent, and with it the
  shell's token. `SysProcAttr.Token` cannot do this: from the elevated
  launcher it fails with error 1314.
- `CREATE_NO_WINDOW` is required. Without it a console program started
  under Explorer exits at once with `0xC0000142`.
- The environment comes from the shell's token. Inheriting the launcher's
  would give the program the administrator's `PATH` and `PSMODULEPATH`.
- The program path must be absolute, so it is never looked up in `PATH` or
  the current folder.
- It fails closed with `ErrNoDesktopUser` in the same cases as
  `deelevate.Do`. The shell is looked up again for every start, because
  Explorer may have restarted.
- Standard error is discarded; the caller gets standard output and the exit
  code.

- It also refuses when UAC is on and Explorer itself was started as
  administrator, for example restarted from an elevated prompt: the program
  would be an administrator too. `deelevate.Do` does not make this check, so
  in that state its writes have administrator rights.

With UAC turned off, or in the built-in Administrator account, the program
runs as administrator. Every program that user starts already does.

Measured on Windows 11 on 2026-12-14 with a spike (#144): the parent, the
flag, the environment and error 1314. The integrity level of the child was
only shown indirectly, by its group list having no enabled Administrators
group.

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
