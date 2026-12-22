# Discord reminders

`internal/reminders` runs the PowerShell scripts of
[windows-discord-reminders](https://github.com/haohow123/windows-discord-reminders)
from the launcher (#144). `Client` runs one script; `Service` is what the
frontend calls and what sends while the launcher is open.

## Off until the user turns it on

Choosing a file does not turn reminders on. Until the user flips 跟著
launcher, nothing goes to Discord, the test message included
(`ErrOff`). A test through Windows notifications contacts nobody and is
allowed while off. Turning reminders off works even when the scripts cannot
run, and a user who has chosen no file never starts PowerShell.

## What the launcher keeps

- `snapshot.json` in the scripts folder: a copy of the chosen file, written
  by the scripts after they accept it. Editing or deleting the original
  changes nothing until it is chosen again. A refused file leaves the
  previous copy in use.
- In `settings.json`, under `reminders`: on or off, the file's name (not its
  path), the day it was chosen, the last day whose 00:00 was handled, and
  whether the home card is hidden.

## Sending while the launcher is open

A heartbeat wakes at every minute. It reads today's times from the script
once a day and after a new file is chosen, and starts `send.ps1`
for each time that has come. Nothing is made up for the time the launcher
was closed, with one exception: today's 00:00 (the to-dos and anything else set
for that time) is sent once when the launcher opens later that day. 00:00
is tried every day even when the script does not list it: asked after
midnight, the script no longer counts an event whose last day is today.
`send.ps1` does nothing when nothing is due. Turning reminders on, or choosing a new file
while they are on, counts today's 00:00 as handled, so neither sends a
surprise poll.

If the computer already has scheduled tasks from the reminders scripts, the
launcher sends nothing, so nothing arrives twice. It asks again before every
send. When the question itself fails it sends anyway: a duplicate is better
than a missed reminder.

Turning reminders off cancels a send under way and kills its script. A
message Discord already has is not taken back. When on and off are pressed
quickly, the last press wins even if turning on is still waiting for a
script.

## Settings that could not be read at startup

`Service` keeps the settings as unread and tries again on the next call from
the UI, instead of treating them as empty and saving that over the user's.

## The editor page

開啟 reminders 網頁 starts `explorer.exe <url>` as the desktop user, so the
browser does not run as administrator. The address is a constant.
`explorer.exe` returns exit code 1 when it works, so the code is ignored.

## Screens

The layout follows the canvas 「launcher：接下來 7 天」 linked in #144.

- The home card shows one state, the first that applies: scheduled tasks
  exist, off with nothing read yet or the read failed, the read failed, the
  file is refused, off, what is left today, what comes next. 「還有 N 個活動」 compares the time of each event with the clock,
  because `events[].dates` keeps today after the time has passed.
- 不需要 hides the card for a user with no file. The row in the settings page
  is the way back.
- 接下來 7 天 and 提醒設定 open each other. The one already open underneath is
  shown by closing the one on top, so two is the most that stack.
- Without a webhook the to-dos arrive as one notification, so the text does
  not say 投票.
- The reasons a test failed are the wording of the module's README.
  `TestFailureWordingMatchesTheModule` compares the two.
- The file's own problems are shown as the script wrote them. Whether it has
  a webhook is shown; the address never is.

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

## How long a script may take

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
