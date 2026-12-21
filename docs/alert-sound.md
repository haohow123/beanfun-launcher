# Alert sound

When the game server comes back online, the launcher plays the alert
sound the user picked on the settings page, then shows a toast. The code
is in `internal/alertsound` (`service.go` for the list, the saved choice
and the fallbacks; `player.go` for turning a choice into something
Windows can play).

The automatic alert and the settings page's preview button go through the
same `Play`, which calls Win32 `PlaySoundW` asynchronously. A new sound
stops the one still playing, so previews never overlap. Previewing 無聲
plays nothing and stops nothing. A preview has no fallback: if the sound
cannot be played, the settings page gets the error.

A custom sound whose file is gone fails before `PlaySoundW` is called,
at the symlink check, and `Play` returns `sound file not found` wrapping
the file-system error. The settings page shows the same sentence for it
as for a file Windows cannot play. `TestPlay_CustomFileGone_SaysSoundFileNotFound`
holds the text, and the vitest
`自訂音檔被刪掉後試聽，說的是音檔無法播放` holds the sentence.

## The list on the settings page

`Options` lists, in this order:

1. 無聲 (no sound).
2. The `.wav` files in `%WINDIR%\Media`, compared without case. They are
   grouped by file name, again without case: names starting with
   `Windows ` (with the space, so `Windowsfoo.wav` is not in the group),
   then `Alarm`, then `Ring`, then everything else. Each group is sorted
   alphabetically without case, except that `Windows Logon.wav` (the
   default sound) is always first in the Windows group, even though it
   sorts after `Windows Background.wav`. The label drops the extension.
3. The WAV files the user added, in the order they were added. The label
   is the file name.

If the `Media` folder cannot be listed, `Options` leaves out the built-in
sounds and still lists 無聲 and the added files.

The macOS dev build lists no built-in sounds and cannot play any sound.

## The default sound

`DefaultSound` is `Windows Logon.wav`. The launcher falls back to it when
the saved choice is invalid or cannot be played. `KindDefault`, the
Windows `SystemDefault` alias, is only the last fallback when the default
sound also fails. It is never listed and cannot be selected.

## Selecting a sound

`Select` saves the choice only if it is in the current list:

- 無聲 is always accepted.
- `KindDefault` is refused.
- A built-in must match a file in the `Media` folder, compared without
  case. What gets saved is the folder's own spelling of the name, not the
  caller's, so `windows logon.wav` is saved as `Windows Logon.wav`.
- A custom path must be in the added list, compared without case,
  because Windows paths ignore case. `Select` cleans the path first, so
  `C:\a\..\ding.wav` matches a saved `C:\ding.wav`, and the cleaned path
  is what gets saved.

A choice that is not in the list is rejected and nothing is saved.

## Adding and removing a custom sound

`AddCustom` accepts a path only if:

1. It is a local path (`localpath.Check`): on Windows a drive-letter path
   on a local drive, so no UNC share or mapped network drive.
2. After `filepath.Clean`, it is not a symlink (`localpath.RejectLink`).
3. It is a WAV file (`ValidateWAV`): at most 255 UTF-16 code units (the
   limit of `PlaySoundW`'s buffer), readable, and starting with a
   `RIFF`…`WAVE` header.

It saves the cleaned path. A path already in the list, compared without
case, is not added twice. The added sound becomes the selection, spelled
as the caller passed it.

`RemoveCustom` cleans the path, drops it from the list, compared without
case, and
never touches the file on disk. If the removed path was selected, again
compared without case, the selection falls back to the default sound.

## Loading the saved choice

The saved choice comes from the settings file, which can be edited
outside the launcher. On load, `sanitizePrefs`:

- Cleans each added path with `filepath.Clean`, so `C:\a\..\ding.wav`
  becomes `C:\ding.wav`. Paths that are not local are dropped. A path
  that differs from an earlier one only by case is dropped as a
  duplicate.
- Cleans the selected custom path the same way.
- Replaces the selection with the default sound when it is not valid: a
  `KindDefault` saved by an older version, an unknown kind, a built-in
  name that is empty or contains `\` or `/`, or a custom path that is not
  local or not in the list. A built-in whose file is gone from `Media`
  is kept, and shows as missing (see below).

The cleaned values stay in memory and are written on the next save. If
the settings file cannot be read, the service reloads it before its next
use.

## Missing sounds

A custom sound is marked missing in `Options`, and the selection in
`Selected`, when it cannot be played now. The check runs each time, not
once at load, because a local drive can become a mapped network drive
later. It runs in this order and stops at the first failure:

1. Not a local path.
2. A symlink, or `Lstat` fails. This includes a symlink that was already
   in the settings file and never went through `AddCustom`.
3. `Stat` fails.

Steps 1 and 2 run before `Stat` because `Stat` follows a symlink and
reads a network drive, which would open an SMB connection.

A selected built-in is missing when `Stat` on its file in `Media` fails.
The built-ins in `Options` come from listing that folder, so they are
never marked missing. 無聲 is never missing.

`Play` repeats steps 1 and 2 for a custom sound and the name check for a
built-in, so a tampered settings file cannot play a file outside `Media`
or on a network share.

## Fallbacks when the alert plays

`PlaySelected` never plays the same target twice:

1. If the selection is missing, it plays the default sound instead.
2. If playing fails and the sound was not the default sound, it tries the
   default sound.
3. If the default sound fails, it plays the `SystemDefault` alias.

So when the selection is the default sound and it fails, step 3 follows
directly, without a second try of the default sound.

## Testing

On macOS a backslash UNC path (`\\host\share\x.wav`) already fails as
"not absolute", so a test of the
Windows rules would pass even without the UNC check. Tests of the Windows
rules set `localpath.CheckFn` to `localpath.CheckWindowsPath` and fake
`localpath.IsRemoteDriveFn` and `localpath.LstatFn`, so they run the real
Windows check on any host.
