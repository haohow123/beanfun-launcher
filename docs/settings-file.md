# The settings file

How `internal/settings` reads and writes `settings.json`: the alert sound,
the game path, login group names and the appearance. It never holds
credentials (see [PRIVACY.md](../PRIVACY.md)). Where the file lives is in
README.md and PRIVACY.md. A mutex in `File` keeps concurrent Wails calls
from racing.

## Reading

`File.Load` never fails; it always returns usable settings.

- No file, or no config directory: the defaults.
- The file exists but cannot be read: the defaults, and writes are refused
  so the file is not overwritten (see Writing). The game path is the
  exception: `LoadGameExePath` returns the path last read or saved since the
  launcher started, or `ErrUnreadable` when there is none, so a locked file
  never makes the launcher start a different copy of the game
  ([game-path.md](game-path.md)).
- The file is not valid JSON: the defaults. The next write first moves the
  bad file aside (see Writing).
- `alertSound.selected.kind` is one this build does not know: only the
  alert sound goes back to its default. The game path and the other fields
  are kept, because they are set separately on the settings page.
- The game path is trimmed of surrounding whitespace. Unlike
  `SetGamePath` ([game-path.md](game-path.md)), loading does not strip
  quotes. Otherwise the path is kept as written, even when it is not a
  valid path: `checkGameExe` reports the problem to the user, instead of
  the path silently disappearing.
- Login IDs and names are trimmed, and entries with a blank ID or blank
  name are dropped. `SaveLoginName` cleans the same way, so saving an
  empty name removes the entry.
- An unknown appearance falls back to following the system.

Tests (`internal/settings/settings_test.go`): `TestFile_Load_MissingFile`,
`TestFile_Load_CorruptJSON`, `TestFile_Load_UnknownKind`,
`TestFile_Load_UnknownKind_KeepsGameExePath`,
`TestFile_Load_GameExePath_Trimmed`,
`TestFile_Load_InvalidGameExePath_Retained`,
`TestFile_Load_DropsBlankLoginNames`, `TestFile_LoginNames`;
`TestFile_LoadGameExePath_WhileUnreadable`,
`TestFile_LoadGameExePath_CorruptFileIsNotRemembered`
(`settings_failure_test.go`);
`TestFile_Appearance` (`appearance_test.go`).

## The banner in the UI

`Status` reports whether the file is unreadable or corrupt, and where a
corrupt file was backed up. `SettingsStatusBanner` shows that on every
page, so the defaults on screen are not mistaken for saved values. When
`Status` itself cannot be read the banner says so too
([query-errors.md](query-errors.md)).

## Writing

Every setter (`SavePrefs`, `SaveGameExePath`, `SaveLoginName`,
`SaveAppearance`, `SaveReminders`) reads the file again and replaces only its own field, so
saving one setting never drops another, including after a load that reset
an unknown alert sound kind.

- An unreadable file is never written over: the setter returns the error
  and the file stays as it is.
- A corrupt file is renamed to `settings.json.corrupt-<date>-<time>` before
  the new file is written. `Status` reports the backup path so the UI can
  tell the user.
- The new content goes to a temporary file in the same folder, is synced to
  disk, then renamed over `settings.json`, so a crash leaves either the old
  or the new file. No temporary file is left behind.
- Outside Windows the file is `0600` and the folder `0700` when the launcher
  creates the folder. An existing folder keeps its mode.
- The write runs as the desktop user ([elevation.md](elevation.md)).

Tests: `TestFile_SaveGameExePath_OtherSectionUntouched`,
`TestFile_Load_UnknownKind_KeepsGameExePath`, `TestFile_Save_Permissions`,
`TestFile_Save_NoLeftoverTempFile`;
`TestFile_SaveAppearance_OtherFieldsUntouched` (`appearance_test.go`); in
`settings_failure_test.go`:
`TestFile_Save_UnreadableFileIsNotOverwritten`,
`TestFile_Save_CorruptFileIsBackedUp`, `TestFile_Status`.
