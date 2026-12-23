import { GameCheck, GamePathSource } from "@bindings/launcher"
import { Status } from "@bindings/settings"

import { GAME, gamePath } from "./fakeBackend"
import { expect, test } from "./launcher"

test("設定頁全部收合", async ({ launcher, page }) => {
  await launcher.open()
  await launcher.openSettings()
  await expect(page.getByText("預設清單・不提醒")).toBeVisible()
  await launcher.shot("設定-收合")
})

test("測試遊戲位置", async ({ launcher, page }) => {
  await launcher.open({ backend: { "launcher.TestGamePath": () => new GameCheck({ path: GAME, ok: true }) } })
  await launcher.openSettings()
  await page.getByRole("button", { name: "測試", exact: true }).click()
  await expect(page.getByText(`✓ 找到遊戲：${GAME}`)).toBeVisible()
  await launcher.shot("設定-測試成功")
})

test("環境變數指定的遊戲位置無效", async ({ launcher, page }) => {
  await launcher.open({
    backend: {
      "launcher.GamePath": () =>
        gamePath({ source: GamePathSource.GamePathEnv, check: new GameCheck({ path: GAME, ok: false, problem: "game executable not found" }) }),
    },
  })
  await launcher.openSettings()
  await expect(page.getByText("環境變數 BEANFUN_GAME_EXE 指定的路徑無效")).toBeVisible()
  await launcher.shot("設定-環境變數")
})

test("提示音清單有分組，找不到的檔案不能試聽", async ({ launcher, page }) => {
  await launcher.open()
  await launcher.openSettings("伺服器開機提示音")
  await expect(page.getByRole("radio", { name: "Alarm10" })).toBeChecked()
  await expect(page.getByRole("button", { name: "試聽 old.wav" })).toBeDisabled()
  await page.getByText("只支援 WAV 檔").scrollIntoViewIfNeeded()
  await launcher.shot("設定-提示音")
})

test("設定檔讀不到", async ({ launcher, page }) => {
  await launcher.open({ backend: { "settings.Status": () => new Status({ problem: "unreadable" }) } })
  await expect(page.getByText("設定檔目前讀不到")).toBeVisible()
  await launcher.shot("首頁-設定檔讀不到")
})

test("鍵盤焦點和已選取分得開", async ({ launcher, page }) => {
  await launcher.open()
  await launcher.openSettings()
  await expect(page.getByRole("radio", { name: "系統" })).toBeChecked()
  await page.keyboard.press("Tab")
  await expect(page.getByRole("radio", { name: "系統" })).toBeFocused()
  await launcher.shot("設定-鍵盤焦點")
})
