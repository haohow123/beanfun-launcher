# When a read fails in the UI

What the frontend shows when a TanStack Query read fails. A failed read
never rejects the caller: the error lands on the query, so each screen has
to show it. The components are `StaleHint` and `LoadError` in
`frontend/src/components`.

## The two cases

- **Nothing loaded yet** (`isLoadingError`): the place where the data would
  be shows `讀不到<what>：<reason>` and a 重試 button (`LoadError`). The
  reason comes from `friendlyError` ([errors.md](errors.md)).
- **A reload failed and older data exists** (`isRefetchError`): the older
  data stays on screen and stays usable. A one-line hint next to it says
  `<what>讀取失敗，顯示的是上次的資料` with a 重試 button (`StaleHint`). The
  hint gives no reason. While the retry runs the button is disabled and
  reads 重試中…. The hint goes away when a read succeeds.

Older data is never thrown away because a reload failed. The login list
is the case that matters most: a failed read of it is not an empty list,
so it must not send the user to the login page.

## Per query

| Query | Nothing loaded yet | Reload failed |
|---|---|---|
| Login list | A page with the banner and `讀不到登入狀態` in place of the login or home page (`LoginsErrorPage`) | Home page stays, hint above the first group |
| Game accounts of one login | `讀不到遊戲帳號` inside the group | Accounts stay, hint under the group header, shown even when the group is collapsed |
| Alert sound options | `讀不到提示音` inside the list card | List stays, one hint above the card for options and selection together; its retry reads both |
| Alert sound selection | `讀不到目前選的提示音` with its reason and a retry above the card, no row is marked; left out when the options failed too, since that error's retry reads both | Same hint as the options |
| Game path | `讀不到遊戲位置` with a retry under the description; the input's placeholder is empty so it does not claim the game was not found | Saved path stays, hint under the description |
| Settings file status | The settings banner says `讀不到設定檔狀態，畫面上的值可能不是已存的設定。` with 重新讀取 | Same banner, shown in place of the last known status |
| Reminders | The home card says why sending is paused or `讀不到提醒設定，點開可以重試。`; 近期提醒 and the section on the settings page show `讀不到提醒設定` with a retry, and the collapsed section header says `讀不到設定`. The switch still works | Older data stays; the hint is at the top of 近期提醒 and under 設定檔 in the section, not on the home card |
| Server status, QR code | Unchanged: the banner shows 狀態未知, the login page shows 產生失敗 with its reason | |

A login list that loaded as empty and then fails to reload still shows the
login page with no hint: there is nothing older to protect. The exception
is after a QR login is approved: the page is waiting for the reloaded list,
so a failed reload shows `讀不到登入狀態` with 重試 where 登入成功,載入中… was.

An error block stays on screen while its retry runs, with
`重新讀取<what>中…` and a disabled 重試中… button, so nothing disappears and
comes back (design-language: 畫面不要自己變). A query with no data goes
back to pending when it is read again, so each place keys on "a read has
failed before" (`errorUpdateCount`), not on the current error. This holds
for the login list, a login's game accounts, the reminder settings on the
settings page and in 近期提醒, and the saved Discord settings. The home
reminder card keeps its download failure text while 重試 downloads again.

Where the message itself has to stay, not only the fact that something
failed, `useLastSettled` (`frontend/src/lib/useLastSettled.ts`) keeps the
last error until the new result arrives: success removes it, another
failure replaces it. Starting a mutation again drops its error, and so does
reading a query that has no data. This holds for:

- 進入遊戲, on the same account only; starting another account removes it.
  Only the error is kept. The password shown for pasting by hand is removed
  as soon as the button is pressed again.
- 啟動(可切換帳號).
- The home reminder card when the settings cannot be read, so the sentence
  about the missing Windows desktop does not turn into the general one.
- `預設清單沒有套用` under 清單 on the settings page. It also goes away as
  soon as the default list has replaced another list, before the rest has
  been read again. It never appears after a successful retry of a failed
  update (`這次沒更新成功`), which is a different message.

The game path placeholder is empty whenever no game path has loaded,
including while the first read or a retry is running.

## The settings page keeps the other page mounted

`App` hides the login or home page with the `hidden` attribute while the
settings page is open instead of unmounting it, so the QR code and the
account list are not reset by going to settings and back. The read-failure
page is one of the pages hidden this way.
The hidden page is also `inert`. How the two pages swap is in
[motion.md](motion.md).

## Tests

`frontend/src/components/StaleHint.test.tsx`; the `讀取失敗` and
`啟動失敗後再按一次` groups in `HomePage.test.tsx`; the reminder cases in
`components/reminders/reminders.test.tsx`; the `讀取失敗` groups in
`SettingsPage.test.tsx` and `SettingsStatusBanner.test.tsx`.
