import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { FRIENDLY, UNKNOWN_ERROR, friendlyError, isGamePathError } from "./errors"

const repo = join(import.meta.dirname, "..", "..", "..")

function goSources(): string {
  return execFileSync("git", ["ls-files", "-z", "--", "*.go"], { cwd: repo, encoding: "utf8" })
    .split("\0")
    .filter((file) => file !== "" && !file.endsWith("_test.go"))
    .map((file) => readFileSync(join(repo, file), "utf8"))
    .join("\n")
}

describe("friendlyError", () => {
  it("每個對應的關鍵字都還出現在 Go 原始碼裡", () => {
    const sources = goSources()
    expect(sources.length).toBeGreaterThan(10_000)
    const missing = FRIENDLY.map(([needle]) => needle).filter((needle) => !sources.includes(needle))
    expect(missing).toEqual([])
  })

  it("認不得的錯誤只顯示通用訊息，不顯示原文", () => {
    const raw = `rename ${["C:", "Users", "someone", "AppData", "settings.json"].join("\\")}: Access is denied.`
    expect(friendlyError(new Error(raw))).toBe(UNKNOWN_ERROR)
    expect(friendlyError("boom")).toBe(UNKNOWN_ERROR)
  })

  it("設定檔讀不到而不能啟動時，說的是設定檔，不叫人去設定遊戲位置", () => {
    const err = new Error("launcher: saved game path unknown: settings: file unreadable: read failed")
    expect(friendlyError(err)).toBe("設定檔目前讀不到，無法確認遊戲位置，請稍後再試")
    expect(isGamePathError(err)).toBe(false)
  })

  it("自訂音檔被刪掉後試聽，說的是音檔無法播放", () => {
    const raw = `sound file not found: GetFileAttributesEx ${["D:", "sounds", "gone.wav"].join("\\")}: The system cannot find the file specified.`
    expect(friendlyError(new Error(raw))).toBe("這個音檔無法播放，請確認檔案還在，或換一個 WAV 檔")
  })

  it("提醒腳本寫不進去時，說是哪個資料夾和怎麼處理，不叫人只是再試一次", () => {
    const text = friendlyError(new Error("reminders: write scripts: open lib.ps1-1.tmp: Access is denied."))
    expect(text).toContain("%LOCALAPPDATA%\\beanfun-launcher")
    expect(text).toContain("改名")
    expect(text).not.toContain("再試一次")
  })

  it("沒有桌面使用者而寫不了提醒腳本時，說的是使用者的問題", () => {
    const text = friendlyError(new Error("reminders: write scripts: deelevate: no desktop user to write as"))
    expect(text).toContain("找不到目前登入的 Windows 使用者")
  })

  it.each([
    ["settings: not saved: rename a b: Access is denied.", "設定沒有存成功，請再試一次"],
    ["settings: not saved: deelevate: no desktop user to write as", "找不到目前登入的 Windows 使用者，這次沒有存檔。請用自己的 Windows 帳號開啟 launcher"],
    [
      "beanfun: login name not saved: settings: not saved: deelevate: no desktop user to write as",
      "找不到目前登入的 Windows 使用者，這次沒有存檔。請用自己的 Windows 帳號開啟 launcher",
    ],
    ["beanfun: login name not saved: settings: file unreadable: open x: Access is denied.", "設定檔目前讀不到，這次沒有存檔，請稍後再試"],
    ["beanfun: login name not saved: settings: not saved: write x: disk full", "名稱沒有存成功，請再試一次"],
  ])("包了好幾層的錯誤取最具體的那一層：%s", (message, want) => {
    expect(friendlyError(new Error(message))).toBe(want)
  })
})
