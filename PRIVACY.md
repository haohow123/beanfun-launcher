# Privacy Policy

beanfun-launcher does not collect, transmit, store, or share any
personal data beyond what is strictly required to operate.

## What the app does

- Logs in to Beanfun via QR code against Gamania's own servers.
- Launches the MapleStory game executable on your local machine. Before
  handing it your account identifier and a one-time OTP as launch
  arguments, the launcher checks that the executable carries a valid
  signature from NEXON Korea Corporation. The check runs entirely on your
  machine and makes no network connection.
- Probes Gamania game-server IPs to display server-up status
  (TCP SYN + close, no application data sent).
- Optionally, shows upcoming events and to-dos from the
  default list or a list you made, and sends reminders from it to a
  Discord channel or as Windows notifications. Both are off until you
  turn them on.

## What the app does NOT do

- No telemetry, no analytics, no error reporting "phone home".
- No network connections beyond the endpoints listed here. Without
  reminders they are all Gamania-owned: `tw.beanfun.com`, `login.beanfun.com`,
  `auth.games.gamania.com`, `tw.hicdn.beanfun.com` (the home page
  banner image), and the game-server IPs `202.80.104.24:8484` and
  `202.80.104.27:8484` for the status probe. The game itself, once
  launched, connects to `tw.login.maplestory.beanfun.com:8484`.
  Beanfun may redirect the login to another of its hosts. The launcher
  follows only over HTTPS and only to hosts of `beanfun.com` and
  `gamania.com`.
- Discord reminders, only while you have 提醒 set to Discord with a webhook
  saved and the launcher is open: the messages built from your list (text,
  role mentions, the link to the latest poll) go to that webhook
  at `discord.com` or `discordapp.com` (or their `ptb.` and `canary.`
  hosts), under `/api/webhooks/` or `/api/v<N>/webhooks/`. After a poll is
  posted, the webhook's own details are read once from the same address,
  to get the server ID for a link to that poll. No Beanfun account, token or identifier is sent.
  Version 0.5.0 could install scheduled tasks that also sent while the
  launcher was closed. The first start of a newer version removes them and
  turns reminders on in the launcher instead; until that has worked, they
  keep sending. Tasks you installed yourself are left alone.
- The default list, only after you press 顯示清單 or 顯示預設清單 or choose
  預設清單: the launcher downloads
  <https://haohow123.github.io/windows-discord-reminders/preset.json>
  (hosted on GitHub Pages) then, each time it starts, every 6 hours while
  it is open, and when you press 立即更新 or 重試. To stop it, press 停用 in
  設定 → 活動與提醒, or switch to a list of your own. The list already
  downloaded stays on your PC, unused, so that choosing the default list
  again still works when the newer list cannot be downloaded or read.
  If you used the default list in version 0.5.0, it counts as turned on. Your settings, webhook and Beanfun data are not
  sent; as with any download, the host sees your IP address.
- The button 開啟 reminders 網頁 opens
  <https://haohow123.github.io/windows-discord-reminders/> in your own
  browser.
- The button 開啟下載頁 opens
  <https://github.com/haohow123/beanfun-launcher/releases/latest> in your own
  browser. The launcher itself does not look for a newer version and never
  downloads one.
- No third-party login providers, no OAuth proxies.
- No auto-update mechanism that downloads code from external
  sources.
- No reading of files outside what is needed to locate the game
  executable (the `BEANFUN_GAME_EXE` environment variable,
  Beanfun's published registry entry, or the path you set on the
  settings page) and confirm a `Data` folder or `Data.wz` archive
  sits next to it, listing the `.wav` files in the Windows `Media`
  folder to offer them as alert sounds, or reading the header of,
  and playing, WAV files you add yourself as alert sounds, or reading
  the `reminders.json` you choose.

## Local data

- **Session tokens** (SKey, WebToken) live only in process
  memory, one set per logged-in Beanfun account, and are dropped
  when that account logs out or its session expires. Never written
  to disk, so every account must scan its QR code again after the
  launcher restarts.
- **OTP** credentials reach the game either as launch arguments
  (when the launcher starts it) or by being typed into an already
  open game window, and only after the game's NEXON signature has
  been checked. The launcher's own copy is zeroed once it has been
  handed over; the copy inside the game process lives as long as
  the game does.
- **Log file** under `~/Library/Caches/beanfun-launcher/` (macOS)
  or `%LOCALAPPDATA%\beanfun-launcher\` (Windows) records
  operational events with all token values redacted. Each sign-in
  records the last four characters of the Beanfun account ID
  (`MainAccountID`, which Beanfun returns after sign-in), or none for
  an ID of four characters or fewer, so the log does not name the
  account. The file is local — never uploaded, never shared.
- **Settings file** at `~/Library/Application Support/beanfun-launcher/settings.json`
  (macOS) or `%APPDATA%\beanfun-launcher\settings.json` (Windows)
  stores the chosen alert sound, the paths of WAV files you added,
  the game executable path you set on the settings page, and the
  names you gave login groups, each keyed by that account's Beanfun
  account ID; the files themselves are never copied or modified.
  If you use reminders it also stores whether they are off, Windows
  notifications or Discord, the name of
  the file you chose, the day you chose it, whether you use the default list
  or your own, when the default list was last updated,
  the last day whose 00:00 reminders were handled, whether you hid the
  home card, which of today's to-dos you ticked and the date you ticked
  them, and how many scheduled tasks of an earlier version were
  removed, until you dismiss that note. Local only, no credentials.
- **Reminders folder** at `%LOCALAPPDATA%\beanfun-launcher\reminders\`
  (Windows) holds the reminder scripts, their log, the link to the latest poll, a copy of
  the `reminders.json` you chose, the default list if you downloaded it, a
  copy of the one in use, and the Discord webhook and role you saved. A `reminders.json` with a webhook fills
  them in when none is saved. While a list or a webhook is being
  checked there is one more copy, deleted right after. The copy that
  scheduled tasks of version 0.5.0 read is deleted with them, and stays
  only if tasks installed another way are mixed in with them. **The
  webhook is stored unencrypted** in its own file, and also in the copy of the
  list while Discord is chosen. Anyone who has the
  URL can post to that channel. To delete it, clear the field and press 儲存.
  The settings page hides it until you press 顯示, and it is never written
  to a log.
  A webhook or role you typed but did not save is kept in memory, also after
  you leave the settings page, until you save it, clear it or close the
  launcher. It is not written to disk until you press 儲存; if that save is
  refused or fails, the copy made for the check is deleted right after.

## Open source

The full source is publicly auditable at
<https://github.com/haohow123/beanfun-launcher>. Anyone can
verify that the claims above match the code.

## Affiliation

beanfun-launcher is **not** affiliated with, endorsed by, or
sponsored by Gamania. All trademarks belong to their respective
owners. Use at your own discretion regarding Gamania's Terms of
Service.

## Contact

Open an issue at
<https://github.com/haohow123/beanfun-launcher/issues>.
