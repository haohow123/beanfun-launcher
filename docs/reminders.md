# Discord reminders

`internal/reminders` runs the PowerShell scripts of
[windows-discord-reminders](https://github.com/haohow123/windows-discord-reminders)
from the launcher (#144). `Client` runs one script; `Service` is what the
frontend calls and what sends while the launcher is open.

## Off until the user turns it on

提醒 is one choice of three: 關, Windows 通知 or Discord. It starts as 關, and
choosing a file does not change it. While it is 關 nothing is sent, the test
message included (`ErrOff`). With Discord chosen but no webhook saved,
nothing is sent either, and nothing falls back to Windows notifications
(`ErrNoWebhook`).
Turning reminders off works even when the scripts cannot run, and a user who
has chosen no file and never installed tasks with 0.5.0 never starts
PowerShell.

## Who decides where messages go

The scripts send to Discord when the file they read has a `webhook`, and show
Windows notifications when it has none. So the launcher builds that file
itself: the content comes from the list, the destination from the user's
choice. `listFor` takes `webhook` and `role` out of every list, and puts the
saved ones in only when the choice is Discord.

| Choice | `webhook` and `role` in `snapshot.json` |
|---|---|
| 關, Windows 通知 | none |
| Discord, with a webhook | the saved ones |
| Discord, no webhook | none, and nothing is sent |

Changing the choice, or the saved webhook while Discord is chosen, goes in
this order: cancel the send under way, write the files, save the settings,
count today's 00:00 as handled, start again. If a step fails, the files go
back to what they were. 關 is saved first and does not wait for a script; the
webhook is taken out of the file right after.

Files and settings cannot be saved in one step, so a crash can leave them
different. Every start makes `snapshot.json` match the choice before anything
is sent; when it cannot, nothing is sent. A test does the same first.

Choosing a file that has a webhook fills in the Discord fields when no webhook
is saved, and the screen says so. A saved one is kept. The choice itself never
changes. The default list never fills them in.

## Settings from 0.5.0

At startup, once: if `discord.json` does not exist, the webhook and role move
there from `snapshot.json`. If `enabled` is set, the choice becomes Discord
with a webhook and Windows 通知 without one, and `enabled` is cleared.

## What the launcher keeps

- `snapshot.json` in the scripts folder: the content of the chosen file with the
  destination above, written by the scripts after they accept it. Editing or deleting the original
  changes nothing until it is chosen again. A refused file leaves the
  previous copy in use. If the copy disappears while the name in
  `settings.json` is still there, every screen asks for the file again
  instead of showing the setup of a first visit.
- `discord.json` in the same folder: the webhook and role from the settings
  page, in plain text, as in `snapshot.json`. It is kept while another choice is
  in use, so going back to Discord needs no pasting. `settings.json` never holds
  them.
- In `settings.json`, under `reminders`: the choice (`channel`), whether the default list is in use, the file's name (not its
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
`send.ps1` does nothing when nothing is due. Changing the choice, saving another webhook for Discord, or choosing a new file
while reminders are on, counts today's 00:00 as handled, so neither sends a
surprise poll.

If the computer already has scheduled tasks from the reminders scripts, the
launcher sends nothing, so nothing arrives twice. It asks again before every
send. When the question itself fails it sends anyway: a duplicate is better
than a missed reminder. The settings and 接下來 7 天 say so in one line each,
without a button: whoever wants those tasks gone removes them the way they
were installed. The home card shows its normal content.

Turning reminders off, or changing where they go, cancels a send under way and kills its script. A
message Discord already has is not taken back, and that includes the one
being posted at that moment: it can still appear, without an `OK` line in the
log, because the script is killed before it hears back. Nothing after it is
sent (#239). When the choices are pressed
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

- The home card shows one state, the first that applies: the read failed, the
  file is refused, what is left today, what comes next. It shows the same
  whether reminders are on or off; when nothing will be sent the bell is
  crossed out. 「還有 N 個活動」 compares the time of each event with the clock,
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
- As Windows notifications the to-dos arrive as one notification, so the text
  says 投票 only when Discord is chosen.
- The reasons a test failed are the wording of the module's README.
  `TestFailureWordingMatchesTheModule` compares the two.
- The file's own problems, and those of the webhook and role, are shown as the
  script wrote them. The webhook is masked until the user presses 顯示.

## The default list

使用預設清單 and 更新行事曆 download `preset.json`, the list the reminders web
page publishes, so 接下來 7 天 works without making a file first (#237). It is
downloaded only when the user presses one of them, and only from that URL:
a redirect, any status but 200 and more than 256 KB are refused.

The download replaces the to-dos, notices, events and `remind`. A `webhook` or
`role` in it is dropped before anything else, so the published list cannot
decide where messages go.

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

Apart from `webhook` and `role` (above), the launcher never
interprets `reminders.json`. The webhook and role typed in the settings are
checked by the scripts too, in a file with nothing else but an empty list. It never validates it or decides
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

`discord.json` and `snapshot.json` may hold a Discord webhook URL, which lets anyone post to
the channel. The scripts promise not to print it. The launcher does not rely
on that: an unusable answer is reported by script name, exit code and size,
never by content (`TestClient_UnusableOutput`), and standard error is
discarded. `TestWebhookStaysOutOfErrorsLogsAndSettings` guards the launcher's
own side. Wails logs the arguments of a call only at debug level, which no
build of this launcher turns on.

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
