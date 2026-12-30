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
has no list and never installed tasks with 0.5.0 never starts PowerShell.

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

When `list` is not set, the list comes from `preset`: true means the default
list, which counts as agreed to, and a file or a file name without it means
the user's own. `snapshot.json` is copied to the matching file below.

## What the launcher keeps

- `default.json` and `custom.json` in the scripts folder: the default list as
  last downloaded, and the content of the file the user chose. Neither holds a
  webhook or role. Both are kept while the other is in use, so going back
  needs no choosing again. Editing or deleting the chosen file changes nothing
  until it is chosen again.
- `snapshot.json` in the same folder: what the scripts read, built from the
  list in use and the destination above. Every start builds it again, so a
  switch cut short is finished then. If `custom.json` disappears, the snapshot
  takes its place; if both do, every screen asks for the file again.
- `discord.json` in the same folder: the webhook and role from the settings
  page, in plain text, as in `snapshot.json`. It is kept while another choice is
  in use, so going back to Discord needs no pasting. `settings.json` never holds
  them.
- In `settings.json`, under `reminders`: the choice (`channel`), which list is in use (`list`:
  `default`, `custom`, `none` after 停用, or nothing before the first choice),
  when the default list was last updated, the chosen file's name (not its
  path), the day it was chosen, the last day whose 00:00 was handled,
  whether the home card is hidden, the names of the to-dos ticked today
  (`done`) and the day they were ticked (`doneOn`), and how many old tasks were removed until
  the user has read the note (`tasksRemoved`). `tasksVersion` and
  `tasksChange` come from 0.5.0: see [Tasks installed by
  0.5.0](#tasks-installed-by-050).

## Sending while the launcher is open

A heartbeat wakes at every minute. It reads today's times from the script
once a day and after the list changes, and starts `send.ps1`
for each time that has come. Nothing is made up for the time the launcher
was closed, with one exception: today's 00:00 (the to-dos and anything else set
for that time) is sent once when the launcher opens later that day. 00:00
is tried every day even when the script does not list it: asked after
midnight, the script no longer counts an event whose last day is today.
`send.ps1` does nothing when nothing is due. Changing the choice, saving another webhook for Discord, or choosing another
list while reminders are on, counts today's 00:00 as handled, so neither sends a
surprise poll.

If the computer already has scheduled tasks from the reminders scripts, the
launcher sends nothing, so nothing arrives twice. It asks again before every
send. When the question itself fails it sends anyway: a duplicate is better
than a missed reminder. The settings say so in one line,
without a button: whoever wants those tasks gone removes them the way they
were installed. The home card shows its normal content.

Turning reminders off, or changing where they go, cancels a send under way and kills its script. A
message Discord already has is not taken back, and that includes the one
being posted at that moment: it can still appear, without an `OK` line in the
log, because the script is killed before it hears back. Nothing after it is
sent (#239). When the choices are pressed
quickly, the last press wins even if turning on is still waiting for a
script.

## Ticking today's to-dos

`SetTaskDone(day, name, done)` records one tick (#269). `State` returns the
result as `doneOn` and `done`; it is not in `Overview`, because reading that
runs PowerShell.

- Only today's ticks are kept: no history, and nothing for the days ahead.
  When `doneOn` is not today, nothing counts as ticked, and the next tick
  starts from an empty list.
- A to-do is known by its name, which the scripts require to be unique in a
  list. An update or another list clears nothing: the same name stays ticked,
  and a name that is not in the list does not count.
- It works whether reminders are off, Windows notifications or Discord, and
  does not change what is sent. The Discord poll knows nothing of it, and
  reminders go out even when everything is ticked.
- `day` is the day the screen shows. When it is no longer today, just after
  midnight, the tick is not saved and is not an error: the frontend is told to
  read again and shows the new day.
- When saving fails, nothing changes in memory or in the file. `update` copies
  only the outer `Prefs`, so a change to `Done` must put in a new slice.

`watchDay` compares the date with the clock every minute and tells the frontend
when it changed. It starts with the launcher and never stops, whatever is
chosen, because the heartbeat that sends runs only while something can be sent.
The day it compares with is taken before its first run, so a launcher started at
23:59 does not miss the change.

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
Until a read works, `update` refuses every change and returns the read error.

## The editor page

開啟 reminders 網頁 starts `explorer.exe <url>` as the desktop user, so the
browser does not run as administrator. The address is a constant.
`explorer.exe` returns exit code 1 when it works, so the code is ignored.

## Screens

The layout follows #268 and #269, not the canvas linked in #144.

- The home card shows one state, the first that applies:

  | State | Card |
  |---|---|
  | There is a list | Today's events and to-dos, or what comes next. A failed update, a refused new file and tasks from elsewhere change nothing here. |
  | The user's own list is gone | A warning, with 重新選擇 |
  | No list, and the chosen file was refused | How many problems it has, with 設定 |
  | The default list is chosen but not there yet | 還沒下載到清單 and the reason, with 重試 |
  | 不需要 or 停用 was pressed | Nothing. The settings are the way back. |
  | First visit | Where the list comes from, with 不需要 and 顯示清單 |

  It shows the same whether reminders are on or off; when nothing will be sent
  the bell is crossed out. The note about removed tasks is shown above it until
  知道了 is pressed and saved.
- With a list, the card's title counts today's events and to-dos, by the
  card's own rows (see "The home card's rows" below; #281 left the card as it
  was). Below the title, one line each and cut off when too long: up to three
  of today's rows (time, name, text), today's to-dos, and, when no event has a
  row today, the next day within two weeks that has one.
- 近期提醒 has four parts, from top to bottom: 今天的待辦, 進行中的活動, 接下來兩週 and
  之後的待辦. It is one page that scrolls down and never sideways.
- Each of today's to-dos has a checkbox, and the whole row ticks it. A ticked
  one is dimmed and struck through and stays where it is. The heading says how
  many are ticked, as 今天的待辦 5/11. 之後的待辦 cannot be ticked.
- A tick shows at once, before it is saved. Ticks are saved one at a time in
  the order they were clicked, and the saved state is read again only after the
  last one, so several quick clicks never flash back. The day on screen is sent
  with each tick; see "Ticking today's to-dos" for what the backend does with
  it. Reading and saving do not wait for a network connection.
- When a tick cannot be saved, that one row goes back and the reason is written
  under the heading. It stays until a tick clicked after the failure is saved;
  one that was already clicked when it failed does not remove it. Opening
  近期提醒 again starts without it.
- With to-dos today, the card's title says the progress instead of the count:
  今天 1 個活動、待辦 5/11, or 今天的待辦 5/11 without an event, and 待辦都完成了 when
  all are ticked. Its to-do line lists only the ones not ticked yet and is left
  out when none remain. A tick counts only when its date is the day on screen
  and its name is in today's list.
- The activities follow #281, whose rules are shared with the reminders web
  page (windows-discord-reminders#152): both must show the same. The examples
  in #281 are tests in `src/lib/activities.test.ts`, run on
  `src/test/reminderJanuaryDays.json`: what the module's v0.5.0 scripts give
  for the January default list on six days.
- Each entry of `events[].dates` is one occurrence: `date` is its first day,
  `lastDay` its last, `until` when it ends on the last day or empty. The script
  also lists the occurrence that has started and not ended, and a repeating
  event's occurrences only within 14 days.
- Nothing is compared with the clock, only with the day, so a row never moves
  while the page is open: an occurrence that starts or ends today stays where
  it is all day, also after `time` or `until` has passed.
- Where an occurrence goes:

  | Occurrence | Part |
  |---|---|
  | Started before today, last day today or later | 進行中 |
  | Whole day (`time` 00:00) with a period, starts today | 進行中, marked 今天開始 |
  | Has a start time, starts today | 接下來, under 今天 |
  | A single day (`lastDay` is `date`, no `until`), today | 接下來, under 今天 |
  | Starts tomorrow or later | 接下來 |

- 進行中的活動: the left column says what is left (last day minus today):
  今天開始, 今天結束, 明天結束 or 剩 N 天. 今天開始 has the `info` tag and wins over
  the others; 0 to 3 days left has the `warning` tag; 4 to 7 is plain bold; 8 or
  more is dim. The right column is the name, then `到 1/12（二）`, with `until`
  `到 1/03（日）20:30`, on the last day only `到 20:30`, then the note after `；`.
- Collapsed, 進行中 lists 今天開始 and 7 days or fewer left. 看全部 N 個 (N is all
  of them) adds the rest below, so no listed row moves; each group is in the
  order of its last day, then the list's order. The button is there only when
  something is not listed. With nothing listed it says
  `6 個活動進行中，最快 1/12（二）結束`; with nothing in progress,
  現在沒有進行中的活動 and no button.
- 接下來兩週 covers today and the 13 days after it, by the day an occurrence
  starts. Days are in order and written once: 今天 (the `info` tag), 明天, then
  `1/10（日）`. Within a day, whole-day ones come first, then by start time,
  then the list's order. Every row starts with the name, then `開始，到
  2/23（二）`, or `18:00 開始，到 1/03（日）20:30`, or nothing for a single day,
  then the note after `；`. Today's text has the normal colour, other days are
  dim.
- 看全部 in 接下來 is there only when something starts later than two weeks. It
  adds those below a 兩週之後 line and the heading becomes 接下來的活動. Without
  anything in two weeks the part says 兩週內沒有要開始的活動.
- Neither part has a separate "last day" row, and a note is written once.
  A date and a time never break in the middle.
- Every visit starts collapsed. When the list has no occurrence to show at
  all, both activity parts are left out.
- The scrollbar of the real window takes 15px once the page scrolls, so the
  content is 433px wide, not 448px. The two January screen tests take that
  width away, because the test browser hides scrollbars.
- The home card's rows. The card still follows windows-discord-reminders#142.
  `src/test/reminderDays*.json` and `reminderPeriodDays*.json` are copies of
  that repo's `web/src/lib/fixtures/launcherDays*.json`. An occurrence has
  these rows, and it counts for today when one of them is today's:
  - Starting today or later: a row on the first day with the time (00:00 is not
    written) and the period, as `到 1/03（日）20:30`. Without a time the period is
    written `開始，到 2/23（二）`. A single day has no period, or `到 20:30` with
    `until`.
  - Started, 7 days or shorter: a row on today, `進行中，到 1/03（日）20:30`. On
    the last day it is `進行中，到今天 20:30`, or `今天最後一天` without `until`.
  - Longer than 7 days (first to last day, both counted): no row in between, and
    a row on the last day: `最後一天`, or `最後一天，到 20:30`.
  - The note follows the first row listed for that occurrence, after `；`.
- `preview` holds only to-dos. An old list's `kind: "notice"` items arrive in
  `events`, so the launcher no longer reads notices from `preview`.
- 之後的待辦 covers tomorrow to the seventh day. A to-do that is also there the day
  before is not listed again, and a day with nothing left is left out.
- 近期沒有提醒 appears without a list, or when there is no to-do in the 7 days and
  no event at all.
- 近期提醒 shows only the events and to-dos, so that as many as possible fit
  in a small window. It has no text about which list is in use, how reminders
  are sent, a failed update, a refused file, a missing webhook or tasks from
  elsewhere; the settings say all of that. A message appears only when there is
  nothing to list, when the list cannot be used, or when it could not be read
  again.
- With tasks from elsewhere, 提醒 in the settings says how many there are. With a
  channel chosen it is a warning, because the launcher then sends nothing. With
  關 it is a plain note that those tasks still send, because 關 cannot stop
  them.
- The section of the settings page is 活動與提醒, next to 伺服器開機提示音, with
  the blocks 清單 and 提醒. Both sections are collapsed when the launcher starts and keep
  their state until it closes; 外觀 and 遊戲位置 are always open. A collapsed
  header says the current setting, or the problem as a warning. After more than
  two days without an update it says 清單沒更新.
- Without a list, 提醒 cannot be changed. The choice is kept, and the webhook
  fields are hidden. While the default list is not there yet, or the user's own
  list is gone, it can still be turned off.
- Nothing asks for confirmation.
- 設定 on the home card or in 近期提醒 closes that screen and opens the
  settings page with the section expanded and focused. When settings was
  already open underneath, it shows again where it was left. 返回 goes to the home
  page.
- Expanding the section reads the overview again when it is old.
- The reasons a test failed are the wording of the module's README.
  `TestFailureWordingMatchesTheModule` compares the two.
- The file's own problems, and those of the webhook and role, are shown as the
  script wrote them. The webhook is masked until the user presses 顯示.

## The two lists

The default list is `preset.json`, which the reminders web page publishes, so
近期提醒 works without making a file first (#237, #244). The other is a file
the user made on that page. Changing the list never changes where reminders
go, and the other way round.

### Agreeing to the download

Nothing is downloaded until the user presses 顯示清單 or 顯示預設清單, or chooses
預設清單. The setting `list` = `default` is that agreement: there is no second
one. With their own list in use nothing is downloaded. 停用 ends the agreement,
deletes `default.json`, and goes back to the user's own list if there is one.
Without one there is no list, and nothing is sent.

Someone who switches from their own list while offline gets the default list
downloaded earlier, if there is one. Otherwise their own list stays, and
nothing is downloaded later.

### Updating

The launcher downloads at startup, every 6 hours while it is open, and when the
user asks. A minute heartbeat compares the clock with the last try, so sleep
does not delay it. A failed try waits for the next turn like any other.

- Only that one URL. A redirect, any status but 200 and more than 256 KB are
  refused.
- `webhook` and `role` are dropped before anything else, so the published list
  cannot decide where messages go.
- The same content runs no script and changes only the time shown.
- New content goes through the same check as a chosen file. When the scripts
  refuse it, or the download fails, the last one stays in use, and the screens
  say why.
- An update sends nothing. It does not send today's 00:00 again, and does not
  count it as handled either.
- If the user chooses another list or presses 停用 meanwhile, the download is
  cancelled and its result thrown away (`choices`).

At startup the update comes first, then today's 00:00, so that it goes out with
the new list. The download gets 20 seconds; after that the old list is used.
Reminders due during that time are sent when it ends. When there is no list at
all, the day's 00:00 counts as handled, so a first download later that day
sends no poll.

The checked copy is written next to the snapshot and deleted afterwards; one
left by a crash is deleted the next time the scripts are prepared.

Accepted risk: whoever controls that web page controls the text and times of
the list, and with automatic updates those reach the user's own channel, with
the user's own role, without anyone pressing a button. Mentions inside the text
do not work. A reminder already sent today is sent again when an update moves it
to a later time. The user agreed to the updates, can end them with 停用, and the
page is published from the same owner's repository as the scripts this launcher
embeds.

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
