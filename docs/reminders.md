# Discord reminders

`internal/reminders` runs the PowerShell scripts of
[windows-discord-reminders](https://github.com/haohow123/windows-discord-reminders)
from the launcher (#144). `Client` runs one script; `Service` is what the
frontend calls and what sends while the launcher is open.

## Off until the user turns it on

Choosing a file does not turn reminders on. Until the user flips 發送提醒,
nothing goes to Discord, the test message included (`ErrOff`). A test
through Windows notifications contacts nobody and is allowed while off.
Turning reminders off works even when the scripts cannot run, and a user who
has chosen no file and never installed tasks with 0.5.0 never starts
PowerShell.

## What the launcher keeps

- `snapshot.json` in the scripts folder: a copy of the chosen file, written
  by the scripts after they accept it. Editing or deleting the original
  changes nothing until it is chosen again. A refused file leaves the
  previous copy in use. If the copy disappears while the name in
  `settings.json` is still there, every screen asks for the file again
  instead of showing the setup of a first visit.
- In `settings.json`, under `reminders`: on or off, whether the default list is in use, the file's name (not its
  path), the day it was chosen, the last day whose 00:00 was handled,
  whether the home card is hidden, and how many old tasks were removed until
  the user has read the note (`tasksRemoved`). `tasksVersion` and
  `tasksChange` come from 0.5.0: see [Tasks installed by
  0.5.0](#tasks-installed-by-050).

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
than a missed reminder. The settings and 接下來 7 天 say so in one line each,
without a button: whoever wants those tasks gone removes them the way they
were installed. The home card shows its normal content.

Turning reminders off cancels a send under way and kills its script. A
message Discord already has is not taken back, and that includes the one
being posted at that moment: it can still appear, without an `OK` line in the
log, because the script is killed before it hears back. Nothing after it is
sent (#239). When on and off are pressed
quickly, the last press wins even if turning on is still waiting for a
script.

## Tasks changed outside the launcher

Tasks can be installed or removed by the reminders repository's own scripts
while the launcher is open. When its window becomes active again, the
launcher asks the scripts for the current state, so the home card and the
settings page do not keep an old one (#240). It does this only when a file is
chosen. A state read less than 10 seconds ago is kept,
so switching windows quickly does not start PowerShell every time; a change
made within those seconds shows the next time the window becomes active.

## Tasks installed by 0.5.0

The launcher sends only while it is open. Version 0.5.0 could also create
scheduled tasks in `\windows-discord-reminders\`, which would go on sending
an old list. `retireOwnTasks` removes them once, at startup, without asking
(#244).

It runs only when `settings.json` says 0.5.0 installed tasks (`tasksVersion`)
or was in the middle of a change (`tasksChange`), and only after the settings
could be read. The tasks are the launcher's when every one runs the
`send.ps1` in its folder with its `installed.json`. One task from elsewhere
among them is enough to leave all of them alone.

| What Windows has | What happens |
|---|---|
| The launcher's tasks | Removed. With a file, reminders are turned on and today's 00:00 counts as handled. The home card says once how many were removed. |
| Tasks from elsewhere, or mixed | Nothing is removed. The record is cleared. |
| No tasks | The user deleted them: the record is cleared and nothing is turned on. If a change was under way, reminders are turned on, because the user wanted them. |
| No answer, or the removal failed | Nothing changes. The next start tries again; until then the tasks send and the launcher does not. |

`tasksChange` is saved as `remove` before the script starts. If the launcher
is closed between the removal and the next save, the next start sees that a
removal was under way and turns reminders on, instead of leaving the user
with neither. `installed.json`, which can hold the webhook, is deleted once
no tasks are left; with tasks from elsewhere mixed in it stays, because one
of them may read it.

Nothing is sent from the launcher until this has ended, so today's 00:00,
which the tasks already sent, is not sent again. If the user turns reminders
off meanwhile, they stay off.

## Settings that could not be read at startup

`Service` keeps the settings as unread and tries again on the next call from
the UI, instead of treating them as empty and saving that over the user's.

## The editor page

開啟 reminders 網頁 starts `explorer.exe <url>` as the desktop user, so the
browser does not run as administrator. The address is a constant.
`explorer.exe` returns exit code 1 when it works, so the code is ignored.

## Screens

The layout follows the canvas 「launcher：接下來 7 天」 linked in #144.

- The home card shows one state, the first that applies: off with nothing
  read yet or the read failed, the read failed, the file is refused, off,
  what is left today, what comes next. 「還有 N 個活動」 compares the time of each event with the clock,
  because `events[].dates` keeps today after the time has passed. The note
  about removed tasks is shown above it until 知道了 is pressed and saved.
- 不需要 hides the card for a user with no file. The section in the settings
  page is the way back.
- The reminder settings are the section 遊戲重置提醒 of the settings page, next
  to 伺服器開機提示音. Both are collapsed when the launcher starts and keep
  their state until it closes; 外觀 and 遊戲位置 are always open. A collapsed
  header says the current setting, or the problem as a warning.
- 設定 on the home card or in 接下來 7 天 closes that screen and opens the
  settings page with the section expanded and focused. When settings was
  already open underneath, it shows again where it was left. 返回 goes to the home
  page.
- Expanding the section reads the overview again when it is old.
- Without a webhook the to-dos arrive as one notification, so the text does
  not say 投票.
- The reasons a test failed are the wording of the module's README.
  `TestFailureWordingMatchesTheModule` compares the two.
- The file's own problems are shown as the script wrote them. Whether it has
  a webhook is shown; the address never is.

## The default list

使用預設清單 and 更新行事曆 download `preset.json`, the list the reminders web
page publishes, so 接下來 7 天 works without making a file first (#237). It is
downloaded only when the user presses one of them, and only from that URL:
a redirect, any status but 200 and more than 256 KB are refused.

The download replaces the to-dos, notices, events and `remind`. `webhook`
and `role` always come from the snapshot in use, never from the download, so
the published list cannot decide where messages go. A webhook is optional:
without one, reminders are Windows notifications. The launcher has no field
for it; whoever wants Discord sets it once on the web page and chooses that
file, and later updates keep it. If the snapshot in use cannot be read, the
update stops instead of dropping the webhook.

Updating asks first only when the file in use was chosen by the user, because
their own changes are replaced. Their original file is not touched. The
merged file is written next to the snapshot, goes through the same scripts
as a chosen file, and is deleted afterwards; one left by a crash is deleted
the next time the scripts are prepared. A failed download, a refused list, or
another file applied while the download ran leaves the snapshot as it was.

Accepted risk: whoever controls that web page controls the text and times of
the list, so after an update those texts go to the user's own channel with
the user's own role. Mentions inside the text do not work, and nothing
changes until the user presses the button again. The page is published from
the same owner's repository as the scripts this launcher embeds.

## One set of rules

Apart from copying `webhook` and `role` as they are (above), the launcher never
parses `reminders.json`. It never validates it or decides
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
  rename, so nothing ever starts a half-written script.
- All four in one folder, because each reads the `lib.ps1` next to it.
- Not next to the launcher or in a temporary folder: the copy of
  `reminders.json` is here too and must survive moving the launcher.

When the folder cannot be written, for example because it is a link to a
folder the user has no rights to, the screen names the folder and asks the
user to rename it, not to delete it: it also holds the copy of
`reminders.json`. The next action that
runs a script writes the folder again, so the launcher need not restart.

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
retries each message up to three times. Its timeout is ten minutes. Removing
the old tasks gets five, because stopping it halfway leaves some behind.

## Tests

`client_windows_test.go` runs the real scripts with Windows PowerShell in
CI's Windows job, in a folder with Chinese characters and a space: checking a
file, writing a snapshot, refusing a bad file, and reading the task status.
Removing and sending are only tested by command line, because
running them would delete the tasks of whoever runs the tests, or show
notifications.
