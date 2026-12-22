# Discord reminders

`internal/reminders` runs the PowerShell scripts of
[windows-discord-reminders](https://github.com/haohow123/windows-discord-reminders)
from the launcher (#144). `Client` runs one script; `Service` is what the
frontend calls and what sends while the launcher is open.

## Off until the user turns it on

Choosing a file does not turn reminders on. Until the user turns on 發送提醒,
nothing goes to Discord, the test message included
(`ErrOff`), unless the launcher's own scheduled tasks are sending. A test
through Windows notifications contacts nobody and is allowed while off.
Turning reminders off works even when the scripts cannot run, and a user who
has chosen no file and installed no tasks never starts PowerShell.

## What the launcher keeps

- `snapshot.json` in the scripts folder: a copy of the chosen file, written
  by the scripts after they accept it. Editing or deleting the original
  changes nothing until it is chosen again. A refused file leaves the
  previous copy in use. If the copy disappears while the name in
  `settings.json` is still there, every screen asks for the file again
  instead of showing the setup of a first visit.
- `installed.json` in the same folder: the copy the scheduled tasks read.
  It is a separate file because `uninstall.ps1` deletes the one it is given.
- In `settings.json`, under `reminders`: on or off, whether the default list is in use, the file's name (not its
  path), the day it was chosen, the last day whose 00:00 was handled,
  whether the home card is hidden, and a hash of the scripts the scheduled
  tasks were installed with (`tasksVersion`, empty when the launcher has
  installed none), and an install or removal under way (`tasksChange`).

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
chosen or tasks are recorded. A state read less than 10 seconds ago is kept,
so switching windows quickly does not start PowerShell every time; a change
made within those seconds shows the next time the window becomes active.

## Installed to Windows

The settings show one switch, 發送提醒, and under it 發送方式: launcher 開著時
or Windows 排程. The user decides whether reminders are sent and, apart from
that, who sends them; two settings would be harder to read than one switch
named after where the sending happens, which is what the old 跟著 launcher
did.

Windows 排程 creates scheduled tasks that send without the launcher.
Installing turns the launcher's own sending off, so one of the two sends, and
the switch shows on because the tasks send. Picking launcher 開著時 removes the
tasks and turns the launcher's sending back on when a file is chosen
(`RemoveTasks(owner, true)`). Turning the switch off while the tasks are
installed removes them and leaves sending off (`RemoveTasks(owner, false)`):
the launcher's sending is never turned on in between, so nothing goes out in
the seconds before it would be turned off again. Both open a confirm dialog;
cancelling it leaves the switch and the choice as they were. Installing does
not cancel a message already being sent: the new task for that time only runs
tomorrow.

The switch can be turned off whenever the launcher's tasks are installed,
also when the chosen file is gone, so the tasks can always be removed from
the launcher.

**Whose tasks.** The scripts keep every task in
`\windows-discord-reminders\`, whoever installed it. They are the launcher's
only when every one runs the `send.ps1` in its folder with its
`installed.json`; anything else is `other`. Removing the `other` tasks (改由
launcher 發送) deletes the tasks only, not the files they ran.

**What the user saw is what is changed.** `InstallTasks` and `RemoveTasks`
take the owner the dialog showed, ask Windows again, and change nothing when
it differs (`ErrTasksOwner`).

**Tasks that cannot be deleted.** Tasks installed by an administrator can be
read but not deleted. The launcher refuses before it starts (`ErrTasksLocked`),
also when the script cannot tell. It never asks for administrator rights; it
shows the steps. The command it shows uses Task Scheduler directly instead of
`uninstall.ps1`: that script is in a folder any program of the user can write,
so running it as administrator would hand over those rights.

The script's own access-denied message says to run `uninstall.ps1` as
administrator, so it is replaced by the same steps
(`TestTasks_AccessDeniedDoesNotPassOnTheScriptsAdvice`). The steps start
PowerShell with `-NoProfile`, because the profile is also a file any program
of the user can write.

**Out of date.** The tasks are out of date when `installed.json` differs from
`snapshot.json`, when a time the file needs has no task, or when they were not
installed with the embedded scripts. An extra time is not: the task finds
nothing due. The user is told and reinstalls; choosing a file never changes
the tasks by itself.

**New scripts.** A launcher update can bring scripts that need other task
settings. At startup, if `tasksVersion` is not the hash of the embedded
scripts, the tasks are the launcher's and the new scripts accept
`installed.json`, they are reinstalled from that same file without asking,
with reminders off too. Tasks of others are never touched, and tasks the user
deleted are not brought back. Tasks the user disabled in Task Scheduler come
back enabled: the scripts do not report that state.

**A change that stops halfway.** The scripts delete the old tasks before they
register new ones. `tasksChange` is saved before a script starts and cleared
when the result is known, so the next start finishes an install or removal
that was cut short. A removal started by turning the switch off is saved as
`stop`, so finishing it at the next start does not turn the launcher's
sending on. When a change fails and no tasks are left, the launcher
sends again. When some are left, they are shown as out of date and the next
start tries again.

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
  read yet or the read failed, the read failed, scheduled tasks from
  elsewhere, the file is refused, the launcher's tasks are out of date, off,
  what is left today, what comes next. Tasks from elsewhere do not get a
  warning on the card: reminders are being sent, by those tasks, so the card
  shows what is due as usual. The warning and its actions are in 接下來 7 天
  and the settings section. The card is also the way to 接下來 7 天 when
  sending is off, so it keeps its arrow. 「還有 N 個活動」 compares the time of each event with the clock,
  because `events[].dates` keeps today after the time has passed.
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
- Everything that changes the scheduled tasks goes through a confirm dialog
  that says how many. It keeps what it showed when it opened. Focus starts
  on 取消. It has its own title bar, so the window can still be moved,
  minimised and closed.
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
  rename, so a scheduled task never starts a half-written script.
- All four in one folder, because each reads the `lib.ps1` next to it.
- Not next to the launcher or in a temporary folder: scheduled tasks point
  at this path, and must keep working when the launcher is moved or deleted.

When the folder cannot be written, for example because it is a link to a
folder the user has no rights to, the screen names the folder and asks the
user to rename it, not to delete it: it also holds the copy of
`reminders.json` and what the scheduled tasks read. The next action that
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
