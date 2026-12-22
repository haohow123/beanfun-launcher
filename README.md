# beanfun-launcher

> ⚠️ **個人實驗性專案 / Personal experimental project** — usable on Windows, still early: features and UI may change between releases.

第三方 [Beanfun!](https://tw.beanfun.com/) 啟動器，從零打造、以「每行 code 都自己審過」為前提。

A personal third-party launcher for Beanfun (遊戲橘子) games, rewritten from scratch
so every line that touches my Gamania credentials is something I audit and own.

## Disclaimer

本專案為**個人**第三方專案，**並非** Gamania / Beanfun 官方產品。
Beanfun™、樂豆™、Gamania™ 商標屬其各自擁有者。
使用本工具登入 Gamania 帳號時，使用者需自行確認是否符合 Gamania 服務條款。

This project is **not** affiliated with, endorsed by, or sponsored by Gamania.
All trademarks belong to their respective owners. Use is at your own risk and
discretion regarding Gamania's Terms of Service.

## Download

最新版本 / Latest: **[Releases](https://github.com/haohow123/beanfun-launcher/releases/latest)** (Windows)

- Installer: [`beanfun-launcher-amd64-installer.exe`](https://github.com/haohow123/beanfun-launcher/releases/latest/download/beanfun-launcher-amd64-installer.exe)
- Portable: [`beanfun-launcher.exe`](https://github.com/haohow123/beanfun-launcher/releases/latest/download/beanfun-launcher.exe)

## 使用方式 / How to use

### 開啟

安裝版或免安裝版擇一即可。每次開啟時 Windows 都會跳出系統管理員權限確認（UAC）：
新楓之谷本身以系統管理員身分執行，launcher 也要同樣的權限才能把帳密送進遊戲視窗。

### 登入 Beanfun

1. 開啟後畫面中央是 QR code，用 **Beanfun 手機 app** 掃描並在手機上確認。
2. QR code 過期會變淡，按「重新產生 QR code」換一張。
3. 登入狀態只存在記憶體裡，不會寫進磁碟，所以每次重開 launcher 都要重新掃碼。

### 進入遊戲

首頁上方是「啟動(可切換帳號)」按鈕，下面每個 Beanfun 帳號一組，列出它底下的遊戲帳號。
每個遊戲帳號有兩個按鈕：

| 按鈕 | 做什麼 |
|---|---|
| 進入遊戲 | 遊戲還沒開：用這個帳號直接開遊戲，略過遊戲的登入畫面。<br>遊戲已經開在登入畫面：把帳號和一次性密碼打進遊戲視窗並送出（遊戲的帳號欄要是游標所在的位置）。 |
| 複製帳密 | 產生新的一次性密碼，把「帳號、換行、密碼」複製到剪貼簿，自己貼進遊戲。 |

- **啟動(可切換帳號)**：開遊戲但停在遊戲自己的登入畫面，不帶任何帳號。直接帶帳號開的遊戲回不到登入畫面；
  想在同一個遊戲視窗裡換帳號，就先用這個按鈕開遊戲，再按要用的帳號的「進入遊戲」。
- 如果打字進遊戲失敗，帳號旁會顯示「手動貼上」並列出一次性密碼，按「複製」自己貼上。
- 「進入遊戲」開遊戲或打字進遊戲視窗前，會先確認遊戲主程式有 NEXON 簽章；簽章不符就停下並說明原因，不會送出帳密。

### 多個 Beanfun 帳號

- 按「＋ 新增 Beanfun 帳號」再掃一次 QR code，最多同時登入 5 個；「← 返回」可取消。
  掃到已經登入的帳號時，會取代原本那一組，不會多開一組。
- 群組標題左邊的箭頭可以收合；名稱旁的 ✎ 可以改名（最多 12 字，Enter 或點旁邊就儲存、Esc 取消、清空恢復預設名稱），
  名稱會依 Beanfun 帳號記住，下次登入同一個帳號會自動套用。
- 每組的「登出」只登出那一組；右上角的「全部登出」會登出全部並回到登入畫面。
- 某個帳號在別處登入或登入失效時，launcher 下一次檢查連線（約每 8 分鐘一次）就會發現，那一組會消失並出現黃色提示。

### 設定（右上角齒輪）

- **遊戲位置**：預設從登錄檔自動偵測。找不到或想指定別的位置時，按「瀏覽…」選 `MapleStory.exe`，
  再按「測試」確認。齒輪上出現黃色警示，代表遊戲位置沒通過檢查，或找不到提示音檔案。
- **伺服器開機提示音**：伺服器從關閉變成開啟時播放，並跳出 Windows 通知。可選 Windows 內建音效、
  用「加入音檔…」加入自己的 WAV 檔，或選「無聲」（通知仍會出現）。
- 畫面上方標題旁的圓點是伺服器狀態，每 2 分鐘檢查一次。

### Discord 提醒的 Windows 排程

提醒平常只在 launcher 開著時發。在設定頁的「遊戲重置提醒」把發送方式選「Windows 排程」並確認後，會在工作排程器的
`\windows-discord-reminders\` 為每個發送時間建立一個排程（例如 `20-00`），用一般使用者權限執行，
關掉 launcher 也會發。

- 移除：在設定頁的「遊戲重置提醒」把發送方式改回「launcher 開著時」，或關掉「發送提醒」。**刪掉 launcher 不會移除這些排程**，要先移除再刪。
- 已經刪掉 launcher 的話，開「命令提示字元」貼上這行：

  ```bat
  powershell -NoProfile -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\beanfun-launcher\reminders\uninstall.ps1" -SnapshotPath "%LOCALAPPDATA%\beanfun-launcher\reminders\installed.json"
  ```

  移除後 `%LOCALAPPDATA%\beanfun-launcher\reminders\` 可以整個刪掉。連這個資料夾都已經刪掉時，
  打開「工作排程器」，直接刪除 `windows-discord-reminders` 裡的排程。

### 出問題時

- Log：`%LOCALAPPDATA%\beanfun-launcher\launcher-<版本>.log`
- 設定檔：`%APPDATA%\beanfun-launcher\settings.json`（存提示音、遊戲位置和群組名稱，不含登入憑證，見 [`PRIVACY.md`](./PRIVACY.md)）
- 回報問題：[GitHub Issues](https://github.com/haohow123/beanfun-launcher/issues)

## Why this exists

Community launchers exist and work, but I want to audit every line that touches
my Gamania credentials. This is a personal rewrite for that reason — not a
replacement product, and not maintained as such. If you want a polished
community launcher, look at [pungin/Beanfun](https://github.com/pungin/Beanfun).

## Security principles (non-negotiable)

1. **No plaintext passwords** — OS keyring only (macOS Keychain / Windows DPAPI).
   In practice this launcher uses QR-code login, so passwords are never typed.
2. **Network connections only to the endpoints listed here.** What the launcher
   contacts on its own is all Gamania's: `tw.beanfun.com`, `login.beanfun.com`, `tw.newlogin.beanfun.com` and
   `tw.hicdn.beanfun.com` (the home page banner image), plus a bare TCP connect to
   MapleStory's login servers (`202.80.104.24` / `.27`, port 8484) to show whether the
   game server is up; no data is sent on that connection. The game itself, once
   launched, connects to `tw.login.maplestory.beanfun.com:8484`. Account credentials,
   tokens and OTPs only ever go to Gamania.
   Two exceptions, both off until you use them. Pressing 使用預設清單 or 更新行事曆
   downloads the default reminder list from
   `https://haohow123.github.io/windows-discord-reminders/preset.json`; nothing about you is
   sent. Discord reminders send the
   messages built from your `reminders.json` to the webhook in that file, at `discord.com` or
   `discordapp.com` (or their `ptb.` and `canary.` hosts), under `/api/webhooks/` or
   `/api/v<N>/webhooks/` only. With no webhook in the file, reminders are Windows
   notifications and contact nobody. If you choose Windows 排程, Task Scheduler runs the
   same scripts and they contact the webhook while the launcher is closed too. 開啟 reminders 網頁 opens
   `haohow123.github.io` in your browser, not in the launcher.
3. **Tokens cleared from memory immediately after use.**
4. **No third-party login providers.** Direct to Gamania only.
5. **No telemetry. No analytics. No auto-updater without signature checks.**

See [`CLAUDE.md`](./CLAUDE.md) for the full project conventions and threat model.

## Stack

- [Wails v3](https://v3.wails.io) — desktop shell, uses native WebView2 on Windows
- Go — backend (Beanfun API client, OS keyring, Win32 DLL injection for locale emulation)
- React + TypeScript + Vite + Tailwind v4 + shadcn/ui — frontend
- [Locale_Remulator](https://github.com/InWILL/Locale_Remulator) — pre-built C++ DLL for
  region emulation so games with locale dependencies run on a TW system. We integrate
  via injection; we do **not** author the DLL.

## Platforms

- **Development**: macOS
- **Target**: Windows 10 / 11 only

Linux and macOS as launch targets are out of scope.

## Build

Prerequisites (versions follow the repo, so they move with each upgrade):

- Go at the version in `go.mod`'s `go` line (with the default `GOTOOLCHAIN=auto`, an older Go downloads it)
- Node at the `node-version` in `.github/workflows/ci.yml`
- [Task](https://taskfile.dev)
- The `wails3` CLI at the same version as the Wails module in `go.mod`:

  ```
  go install github.com/wailsapp/wails/v3/cmd/wails3@$(go list -m -f '{{.Version}}' github.com/wailsapp/wails/v3)
  ```

- For linting, `golangci-lint` at the version pinned in `.github/workflows/ci.yml`

Uses [Task](https://taskfile.dev) as the canonical entry point (wraps `wails3` with
the project's `build/config.yml` and pinned Vite port):

```
task dev               # Hot reload dev server
task build             # Build for current OS
task windows:build     # Cross-compile Windows binary (the deploy target)
```

On Windows, `task dev` runs without elevation and keeps its own WebView2 data; see
[docs/development.md](./docs/development.md).

## License

[MIT](./LICENSE)
