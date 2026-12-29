import type { Page } from "@playwright/test"

import { expect, shot, test, type WindowColor } from "./app"

const FLASH_COLOR = "18,18,18"
const FLASH_LIMIT_MS = 200

async function expectOneColor(page: Page, seen: WindowColor[]) {
  console.log(JSON.stringify(seen))
  const pageColor = await page.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
    if (!canvas) throw new Error("no canvas")
    canvas.fillStyle = getComputedStyle(document.body).backgroundColor
    canvas.fillRect(0, 0, 1, 1)
    return canvas.getImageData(0, 0, 1, 1).data.slice(0, 3).join(",")
  })
  const hasKnownFlash = seen[0]?.rgb === FLASH_COLOR && seen[1] && seen[1].ms < FLASH_LIMIT_MS
  expect((hasKnownFlash ? seen.slice(1) : seen).map((color) => color.rgb)).toEqual([pageColor])
}

test("從打開到全部登出，一路用完整個 launcher", async ({ app }) => {
  const page = await app.start({ appearance: "light" })

  await test.step("淺色視窗從打開到畫面出來，底色都一樣", async () => {
    await expect(page.getByAltText(/QR/i)).toBeVisible()
    await expect(page.getByText("伺服器開啟")).toBeVisible()
    await expectOneColor(page, await app.firstColors())
    await shot(page, "登入")
  })

  await test.step("掃碼登入", async () => {
    await app.approveScan()
    await expect(page.getByText("測試角色甲")).toBeVisible()
    await expect(page.getByText("測試角色乙")).toBeVisible()
    await shot(page, "首頁")
  })

  await test.step("複製帳密", async () => {
    await page.getByRole("button", { name: "複製帳密" }).nth(1).click()
    await expect.poll(() => app.clipboard()).toBe("T9test0000000002\n0000000000")
  })

  await test.step("進入遊戲", async () => {
    await page.getByRole("button", { name: "進入遊戲" }).first().click()
    await expect.poll(() => app.startedGame()).toEqual([app.gamePath, "tw.login.maplestory.beanfun.com", "8484", "BeanFun", "T9test0000000001", "0000000000"])
  })

  await test.step("再加一個帳號", async () => {
    await page.getByRole("button", { name: "新增 Beanfun 帳號" }).click()
    await expect(page.getByAltText(/QR/i)).toBeVisible()
    await app.approveScan()
    await expect(page.getByText("測試角色甲")).toHaveCount(2)
    await shot(page, "兩個帳號")
  })

  await test.step("伺服器開機時送出 Windows 通知，選無聲就沒有聲音", async () => {
    await app.setGameServer("close")
    await expect(page.getByText("伺服器關閉中")).toBeVisible()
    expect(app.takeNotifications()).toEqual([])
    const loudness = await app.listenForSound(4)
    await app.setGameServer("open")
    expect(await loudness()).toBeLessThan(0.001)
    expect(app.takeNotifications()).toEqual(["新楓之谷 MapleStory | 伺服器已開啟"])
  })

  await test.step("下載預設清單，看得到近期提醒", async () => {
    await page.getByRole("button", { name: /^設定/ }).click()
    await page.locator("summary", { hasText: "活動與提醒" }).click()
    await page.getByRole("button", { name: "顯示預設清單" }).click()
    await expect(page.getByText(/今天 .* 更新/).first()).toBeVisible({ timeout: 60_000 })
    await shot(page, "設定-預設清單")
    await page.getByRole("button", { name: /近期提醒/ }).click()
    await expect(page.getByRole("dialog").getByText("每日任務").first()).toBeVisible()
    await shot(page, "近期提醒")
    await page.getByRole("dialog").getByRole("button", { name: "返回" }).click()
  })

  await test.step("勾一個今天的待辦，設定有存檔，首頁的數字也變了", async () => {
    await page.getByRole("main").getByRole("button", { name: "返回" }).click()
    const card = page.locator("#reminder-card")
    await expect(card).toContainText(/待辦 0\/\d+/)
    await card.click()
    const todo = page.getByRole("dialog").getByRole("checkbox").first()
    const name = (await todo.locator("xpath=..").textContent()) ?? ""
    expect(name).not.toBe("")
    await todo.check()
    await expect.poll(() => app.savedSettings()).toContain(JSON.stringify(name))
    await shot(page, "近期提醒-勾一個")
    await page.getByRole("dialog").getByRole("button", { name: "返回" }).click()
    await expect(card).toContainText(/待辦 1\/\d+|待辦都完成了/)
    await expect(page.getByRole("dialog")).toBeHidden()
    await page.getByRole("button", { name: /^設定/ }).click()
  })

  await test.step("測試提醒真的送到 Windows", async () => {
    await page.getByRole("radio", { name: "Windows 通知" }).click({ force: true })
    await expect(page.getByRole("radio", { name: "Windows 通知" })).toBeChecked()
    await page.getByRole("button", { name: "跳一則測試通知" }).click()
    await expect.poll(() => app.takeNotifications(), { timeout: 30_000 }).toEqual(["reminders | 【測試】reminders 通知正常"])
  })

  await test.step("外觀改成深色，設定有存檔", async () => {
    await page.getByRole("radio", { name: "深色" }).click({ force: true })
    await expect(page.getByRole("radio", { name: "深色" })).toBeChecked()
    await expect.poll(() => app.savedSettings()).toContain('"dark"')
    await page.getByRole("button", { name: "返回" }).click()
  })

  await test.step("全部登出，記錄檔沒有帳密", async () => {
    await page.getByRole("button", { name: "全部登出" }).click()
    await expect(page.getByRole("heading", { name: "登入 Beanfun" })).toBeVisible()
    expect(app.log()).not.toMatch(/FAKE_SESSION_KEY|FAKE_WEB_TOKEN|FAKE_AUTH_KEY|0000000000|resetting it to defaults/)
  })
})

test("深色視窗從打開到畫面出來，底色都一樣", async ({ app }) => {
  const page = await app.start({ appearance: "dark" })
  await expect(page.getByText("登入 Beanfun")).toBeVisible()
  await expectOneColor(page, await app.firstColors())
})

test("伺服器開機時播放選的提示音", { tag: "@sound" }, async ({ app }) => {
  const page = await app.start({ alertSound: { selected: { kind: "builtin", name: "Windows Notify.wav" } } })
  await expect(page.getByText("伺服器開啟")).toBeVisible()
  await app.setGameServer("close")
  await expect(page.getByText("伺服器關閉中")).toBeVisible()
  const loudness = await app.listenForSound(4)
  await app.setGameServer("open")
  expect(await loudness()).toBeGreaterThan(0.001)
  expect(app.log()).not.toContain("resetting it to defaults")
})
