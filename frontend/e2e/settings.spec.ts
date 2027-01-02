import { GameCheck, GamePathSource } from "@bindings/launcher"
import { Status } from "@bindings/settings"

import { GAME, gamePath } from "./fakeBackend"
import type { Locator } from "@playwright/test"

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

test("開啟後一直讀不到設定檔時，遊戲位置和測試都說讀不到", async ({ launcher, page }) => {
  const unreadable = () => {
    throw new Error("launcher: saved game path unknown: settings: file unreadable: read failed")
  }
  await launcher.open({
    backend: {
      "settings.Status": () => new Status({ problem: "unreadable" }),
      "launcher.GamePath": unreadable,
      "launcher.TestGamePath": unreadable,
    },
  })
  await launcher.openSettings()
  await expect(page.getByText("讀不到遊戲位置：設定檔目前讀不到")).toBeVisible()
  await page.getByRole("button", { name: "測試", exact: true }).click()
  await expect(page.getByText(/^設定檔目前讀不到，無法確認遊戲位置/)).toBeVisible()
  await launcher.shot("設定-遊戲位置讀不到")
})

test("鍵盤焦點和已選取分得開", async ({ launcher, page }) => {
  await launcher.open()
  await launcher.openSettings()
  await expect(page.getByRole("radio", { name: "系統" })).toBeChecked()
  await page.keyboard.press("Tab")
  await expect(page.getByRole("radio", { name: "系統" })).toBeFocused()
  await launcher.shot("設定-鍵盤焦點")
})

async function paintedColor(element: Locator) {
  const png = (await element.screenshot()).toString("base64")
  return element.page().evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
    const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d")
    if (!canvas) throw new Error("no canvas")
    canvas.drawImage(image, 0, 0)
    return [...canvas.getImageData(8, Math.floor(image.height / 2), 1, 1).data].join(",")
  }, png)
}

test("Windows 對比佈景主題下，看得出切換鈕選了哪一個", async ({ launcher, page }) => {
  await page.emulateMedia({ forcedColors: "active" })
  await launcher.open()
  await launcher.openSettings("活動與提醒")
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(3)
  for (const radio of await page.getByRole("radio", { checked: true }).all()) {
    const other = radio.locator("../..").getByRole("radio", { checked: false }).first()
    expect(await paintedColor(radio.locator(".."))).not.toBe(await paintedColor(other.locator("..")))
  }
  await expect(page.getByRole("region", { name: "清單" })).toHaveCSS("outline-style", "none")
  await launcher.shot("設定-對比佈景主題")
  await page.getByRole("radio", { name: "系統" }).focus()
  await page.keyboard.press("ArrowLeft")
  await launcher.shot("設定-對比佈景主題-焦點")
  await page.getByRole("radio", { name: "Discord" }).scrollIntoViewIfNeeded()
  await launcher.shot("設定-對比佈景主題-提醒")
})

test("設定頁最後一列寫出版本，可以開啟下載頁", async ({ launcher, page }) => {
  let opened = 0
  await launcher.open({
    backend: {
      "reminders.OpenReleases": () => {
        opened += 1
      },
    },
  })
  await launcher.openSettings()
  const row = page.locator("section").filter({ hasText: "launcher 版本" })
  await expect(row.getByText("v0.7.1")).toBeVisible()
  await row.getByRole("button", { name: "開啟下載頁" }).click()
  await expect.poll(() => opened).toBe(1)
  await row.scrollIntoViewIfNeeded()
  await launcher.shot("設定-版本")
})
