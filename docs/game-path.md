# Game path

The launcher needs the path to `MapleStory.exe` before it fetches an OTP.
This page covers where that path comes from, how it is checked, and how
the settings page saves one. The code is in `internal/launcher`
(`gamepath.go`, `gamecheck.go`, and the game-path methods in `service.go`).

## Where the path comes from

`resolveGameExe` takes the first source that has a value:

1. The `BEANFUN_GAME_EXE` environment variable.
2. The path saved on the settings page.
3. The registry: `HKLM\SOFTWARE\Gamania\MAPLESTORY`, value `Path`, which
   holds the install folder. The launcher appends `MapleStory.exe`. The
   macOS dev build has no registry, so this source never has a value there.

Each source is used on its own. The environment variable wins whether or
not the registry has a value, so its lookup must never wait on a registry
hit.

`resolveGameExe` does not check what it returns. A saved path that fails
the check stays in effect, and the check reports the failure against that
path. The launcher does not fall back to the registry, even when the
registry would give a working path: the user chose a path, so the UI says
that path is wrong instead of quietly launching a different one.

The same holds while `settings.json` cannot be read, for example because
another program has it locked:

- If the launcher has read or saved the file since it started, it keeps
  using the saved path it last knew. No saved path is also a known answer,
  so the registry is still used then.
- If it has not, it cannot tell whether the user chose a path. Unless the
  environment variable is set, `GamePath`, `TestGamePath` with an empty
  value and a launch all fail with `saved game path unknown`, which wraps
  `settings: file unreadable` and has its own sentence in the UI, and nothing
  is launched. They work again once the file can be read.

A missing or corrupt file counts as no saved path, so the registry is used.

Tests: `internal/launcher/service_gamepath_unreadable_test.go`,
`TestFile_LoadGameExePath_WhileUnreadable`
(`internal/settings/settings_failure_test.go`).

## Cleaning up a typed or pasted path

The environment variable, `SetGamePath` and `TestGamePath` all pass the
value through `normalizeGamePath` first. It trims surrounding whitespace,
then removes one matching pair of double quotes. That covers a path pasted
with a trailing space, Explorer's "Copy as path" (which wraps the path in
quotes), and `set BEANFUN_GAME_EXE="C:\…\MapleStory.exe"` in a shell.

## The check

`checkGameExe` runs the same check for every source, for the settings
page's test button and for the guard before every launch. Hard failures
set `OK=false` with a problem code. They run in this order and stop at the
first failure:

1. Empty path: `no game path`.
2. Not a local path: `not a local file`. On Windows `localpath.Check`
   accepts only a drive-letter path on a local drive, so no UNC share or
   mapped network drive. The macOS dev build accepts any absolute path
   that does not start with `//`.
3. The extension is not `.exe`, compared without case, so
   `MapleStory.EXE` passes and `.lnk`, `.url` and `.bat` fail:
   `game path is not an exe`. This needs only the string, no disk access.
4. A symlink (`localpath.RejectLink`, which uses `Lstat`):
   `game path is not a file`, or `game executable not found` if nothing is
   there. This runs before any `Stat`, because `Stat` follows a link, and
   a link to a UNC share would open an SMB connection.
5. `Stat` fails: `game executable not found`.
6. A folder: `game path is not a file`.
7. Not signed by NEXON: `game executable is not signed by NEXON`. See
   [beanfun-login-protocol.md](beanfun-login-protocol.md) for the
   signature rule.

A path that passes can still carry warnings, which do not change `OK`:

- `unexpected executable name`: the file is not named `MapleStory.exe`.
  The name is compared without case, because Windows file systems keep
  case but ignore it.
- `game data not found`: the folder has neither a `Data` folder nor a
  `Data.wz` file.

Before a launch, `SpawnGame` and `SpawnGameClean` run the check through
`resolveCheckedGameExe`, after the login check and before looking for an
open game window or starting the game. A failed check ends the launch
there.

`errFromGameCheck` turns each problem code into the matching
`LauncherError`, so the settings page and a launch report the same error
for the same cause.

## Saving from the settings page

`SetGamePath` cleans the value (see above), then:

- An empty value clears the saved path.
- A value that fails `localpath.Check` (step 2 above), or does not end in
  `.exe`, is rejected and nothing is saved.
- Otherwise it saves `filepath.Clean` of the value.

It does not require the file to exist. The test button and the guard
before a launch report a missing file.

`TestGamePath` cleans the value the same way and runs `checkGameExe` on
it. With an empty value it checks the path currently in effect, so the
button shows exactly what a launch would see.

Text typed while a save is still running stays in the input when that save
finishes. Only the text that was saved is replaced by the stored path.

## The settings page input

The input's placeholder is the path found in the registry, or a line
telling the user to press 瀏覽 when nothing was found. It is empty in two
cases: under the environment variable, because 瀏覽 is disabled there and
the placeholder must not tell the user to press it; and when the path
could not be read at all ([query-errors.md](query-errors.md)), because
"not found" would be a guess.

返回 saves an edited path before it leaves the settings page. If that
save fails the page stays open, shows the error and focuses the input, so
the failure is not lost behind the home page.
