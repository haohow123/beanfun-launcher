# Discord reminders

`internal/reminders` runs the PowerShell scripts of
[windows-discord-reminders](https://github.com/haohow123/windows-discord-reminders)
from the launcher (#144). Nothing in the app calls it yet.

## One set of rules

The launcher never parses or validates `reminders.json`, and never decides
what is due. The scripts do, so the launcher, the scripts installed from the
reminders repository and its web page cannot disagree. `Client` has one
method per command of the interface in that repository's README
(「給其他程式呼叫」), and returns the script's JSON as Go values.

A configuration the script refuses is a result, `OK` false with the script's
own messages in `Errors`, not a Go error. The user sees those messages as
written. A Go error means the script could not run or its answer could not
be used.

## Where the scripts come from

They are embedded in the launcher through the Go module
`github.com/haohow123/windows-discord-reminders`; `go.sum` pins their
content. `SyncScripts` writes them to
`%LOCALAPPDATA%\beanfun-launcher\reminders\`:

- Byte for byte. Windows PowerShell 5.1 reads a script without a BOM in the
  system code page, which breaks the Chinese text.
- Only when a script is missing or differs, through a temporary file and a
  rename, so a scheduled task never starts a half-written script.
- All four in one folder, because each reads the `lib.ps1` next to it.
- Not next to the launcher or in a temporary folder: scheduled tasks point
  at this path, and must keep working when the launcher is moved or deleted.

`TestSyncScripts_ListsEveryEmbeddedScript` fails when a new module version
embeds a script `scriptNames` does not list.

## Rights

Every file in the folder is written, and every script started, as the
desktop user: see [elevation.md](elevation.md). Without one, the feature
fails; it never falls back to administrator rights.

## The webhook stays out of logs and errors

`reminders.json` may hold a Discord webhook URL, which lets anyone post to
the channel. The scripts promise not to print it. The launcher does not rely
on that: an unusable answer is reported by script name, exit code and size,
never by content (`TestClient_UnusableOutput`), and standard error is
discarded.

## Sending

`Send` passes the date with the time, so a reminder that starts just before
midnight still counts for the day it was due. It may take minutes: a script
retries each message up to three times. Its timeout is ten minutes. Installing
and removing get five, because stopping them halfway leaves the old tasks
deleted and the new ones missing.

## Tests

`client_windows_test.go` runs the real scripts with Windows PowerShell in
CI's Windows job, in a folder with Chinese characters and a space: checking a
file, writing a snapshot, refusing a bad file, and reading the task status.
Installing, removing and sending are only tested by command line, because
running them would replace the tasks of whoever runs the tests, or show
notifications.
