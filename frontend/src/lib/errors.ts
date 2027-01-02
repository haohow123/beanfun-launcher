const LIST_REFUSED = "reminders: the scripts refuse the new default list"

export const FRIENDLY: ReadonlyArray<readonly [string, string]> = [
  [
    "reminders: write scripts",
    "寫不進提醒腳本的資料夾，請確認磁碟還有空間。還是不行的話，到 %LOCALAPPDATA%\\beanfun-launcher 把 reminders 資料夾改名，再重新選擇清單",
  ],
  ["saved game path unknown", "設定檔目前讀不到，無法確認遊戲位置，請稍後再試"],
  ["settings: file unreadable", "設定檔目前讀不到，這次沒有存檔，請稍後再試"],
  ["no desktop user to write as", "找不到目前登入的 Windows 使用者，這次沒有存檔。請用自己的 Windows 帳號開啟 launcher"],
  ["ip temporarily blocked", "beanfun 暫時鎖定此 IP，請稍後再試"],
  ["redirect outside Gamania refused", "beanfun 轉到不是橘子的網址，為了保護帳號已停止連線。請確認網路環境後再試"],
  ["already running", "遊戲已開啟，請稍候再試"],
  ["game window is not the signed game", "遊戲視窗不是 NEXON 簽章的程式，未送出帳密"],
  ["cannot inspect the game window's process", "無法確認遊戲視窗背後的程式（可能被防作弊阻擋），未送出帳密"],
  ["not a local file", "只支援本機磁碟上的檔案"],
  ["login required", "登入已失效，請重新掃碼"],
  ["beanfun session expired", "登入已失效，請重新掃碼"],
  ["too many logins", "最多同時登入 5 個 Beanfun 帳號"],
  ["login name too long", "名稱最多 12 個字"],
  ["login name not saved", "名稱沒有存成功，請再試一次"],
  ["settings: not saved", "設定沒有存成功，請再試一次"],
  ["not a WAV file", "只支援 WAV 檔"],
  ["path too long", "檔案路徑太長，請把檔案移到較短的路徑"],
  ["sound playback not supported", "此平台不支援播放提示音"],
  ["sound file not found", "這個音檔無法播放，請確認檔案還在，或換一個 WAV 檔"],
  ["PlaySoundW", "這個音檔無法播放，請確認檔案還在，或換一個 WAV 檔"],
  ["no game path", "找不到遊戲執行檔，請到設定指定遊戲位置"],
  ["game executable not found", "找不到遊戲執行檔，請到設定指定遊戲位置"],
  ["game executable is not signed by NEXON", "遊戲執行檔不是 NEXON 簽章的版本，已停止啟動"],
  ["game path is not a file", "指定的遊戲位置不是檔案"],
  ["game path is not an exe", "遊戲位置必須是 .exe 執行檔"],
  ["UAC elevation cancelled", "已取消系統管理員權限確認，遊戲未啟動"],
  ["failed to spawn game process", "遊戲啟動失敗"],
  ["reminders: only available on Windows", "提醒只能在 Windows 上使用"],
  ["reminders: script gave no usable result", "提醒腳本沒有正常執行，請再試一次"],
  ["reminders: could not download the preset", "連不上網路，或清單的網頁暫時有問題"],
  ["reminders: another list was chosen during the download", "下載時清單已經換過，這次沒有套用預設清單"],
  [LIST_REFUSED, "新的清單這一版 launcher 用不了"],
  ["reminders: remove a list", "刪不掉存好的清單，請再試一次"],
  ["reminders: could not parse the list", "launcher 讀不懂這份清單，請到 reminders 網頁重新下載後再選一次"],
  ["reminders: could not read the chosen file", "讀不到這個檔案，請確認檔案還在，再選一次"],
  ["reminders: read the Discord settings", "讀不到存好的 Discord 設定，請再試一次"],
  ["reminders: read the list", "讀不到目前的清單，請再試一次"],
  ["reminders: no file chosen", "還沒有清單"],
  ["reminders: turned off", "提醒已關閉，選好發送方式後才能測試"],
  ["reminders: no webhook set", "還沒填 Discord 的 webhook"],
  ["only supported on Windows", "此平台不支援啟動遊戲"],
]

export const UNKNOWN_ERROR = "發生預期外的錯誤，請再試一次"

// Warning codes from internal/launcher/gamecheck.go checkGameExe, shown by
// the settings-page Test result alongside a passing check.
const GAME_CHECK_WARNINGS: Readonly<Record<string, string>> = {
  "unexpected executable name": "檔名不是 MapleStory.exe，請確認選的是遊戲主程式",
  "game data not found": "這個資料夾裡沒有遊戲資料檔（Data），可能不是安裝目錄，啟動時可能出現 no data file",
}

/** friendlyGameCheckWarning maps a checkGameExe warning code to its Chinese copy, or the raw code if unrecognised. */
export function friendlyGameCheckWarning(code: string): string {
  return GAME_CHECK_WARNINGS[code] ?? code
}

// GAME_CHECK_PROBLEMS maps a checkGameExe problem code to settings-page copy, since the user is already on the settings page and doesn't need a go-to-settings action.
const GAME_CHECK_PROBLEMS: Readonly<Record<string, string>> = {
  "no game path": "找不到遊戲執行檔，請按瀏覽選擇 MapleStory.exe",
  "game executable not found": "找不到遊戲執行檔，請按瀏覽選擇 MapleStory.exe",
  "not a local file": "只支援本機磁碟上的檔案",
  "game path is not a file": "指定的遊戲位置不是檔案",
  "game path is not an exe": "遊戲位置必須是 .exe 執行檔",
  "game executable is not signed by NEXON": "這個檔案不是 NEXON 簽章的 MapleStory，請選擇正版的遊戲主程式",
}

/** friendlyGameCheckProblem maps a checkGameExe problem code to settings-page copy, or the raw code if unrecognised. */
export function friendlyGameCheckProblem(code: string): string {
  return GAME_CHECK_PROBLEMS[code] ?? code
}

/** isGamePathError reports whether err is one of checkGameExe's path-related failures, which the UI pairs with a go-to-settings action. */
export function isGamePathError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return (
    message.includes("no game path") ||
    message.includes("game executable not found") ||
    message.includes("not a local file") ||
    message.includes("game path is not a file") ||
    message.includes("game path is not an exe") ||
    message.includes("game executable is not signed by NEXON")
  )
}

export function isNoDesktopUser(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return message.includes("no desktop user to write as")
}

export function isListRefused(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return message.includes(LIST_REFUSED)
}

export function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  if (isNoDesktopUser(err) && message.startsWith("reminders:")) {
    return "找不到目前登入的 Windows 使用者，提醒無法使用。用自己的 Windows 帳號重新開啟 launcher"
  }
  for (const [needle, friendly] of FRIENDLY) {
    if (message.includes(needle)) return friendly
  }
  return UNKNOWN_ERROR
}

// Matches wails v3's vendored cfd dialog cancellation message (cfd/errors.go), not our own code.
export function isDialogCancelled(err: unknown): boolean {
  return err instanceof Error && err.message.includes("cancelled by user")
}
