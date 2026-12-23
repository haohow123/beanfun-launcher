import { expect, shot, test } from "./app"

test("掃碼登入、複製帳密、進入遊戲、再加一個帳號，最後全部登出", async ({ app }) => {
  const page = await app.start({ appearance: "dark" })
  await expect(page.getByAltText(/QR/i)).toBeVisible()
  await expect(page.getByText("伺服器開啟")).toBeVisible()
  await shot(page, "登入")

  await app.approveScan()
  await expect(page.getByText("測試角色甲")).toBeVisible()
  await expect(page.getByText("測試角色乙")).toBeVisible()
  await shot(page, "首頁")

  await page.getByRole("button", { name: "複製帳密" }).nth(1).click()
  await expect.poll(() => app.clipboard).toBe("T9test0000000002\n0000000000")

  await page.getByRole("button", { name: "進入遊戲" }).first().click()
  await expect.poll(() => app.startedGame()).toEqual([app.gamePath, "tw.login.maplestory.beanfun.com", "8484", "BeanFun", "T9test0000000001", "0000000000"])

  await page.getByRole("button", { name: "新增 Beanfun 帳號" }).click()
  await expect(page.getByAltText(/QR/i)).toBeVisible()
  await app.approveScan()
  await expect(page.getByText("測試角色甲")).toHaveCount(2)
  await shot(page, "兩個帳號")

  await page.getByRole("button", { name: "全部登出" }).click()
  await expect(page.getByRole("heading", { name: "登入 Beanfun" })).toBeVisible()

  expect(app.log()).not.toMatch(/FAKE_SESSION_KEY|FAKE_WEB_TOKEN|FAKE_AUTH_KEY|0000000000/)
})

test("下載預設清單後，看得到接下來 7 天，設定也有存檔", async ({ app }) => {
  const page = await app.start({ appearance: "light" })
  await page.getByRole("button", { name: /^設定/ }).click()
  await page.locator("summary", { hasText: "活動與提醒" }).click()
  await page.getByRole("button", { name: "顯示預設清單" }).click()
  await expect(page.getByText(/今天 .* 更新/).first()).toBeVisible({ timeout: 60_000 })
  await shot(page, "設定-預設清單")
  await page.getByRole("button", { name: /接下來 7 天/ }).click()
  await expect(page.getByText("每日任務").first()).toBeVisible()
  await shot(page, "接下來7天")
  await page.getByRole("dialog").getByRole("button", { name: "返回" }).click()

  await page.getByRole("radio", { name: "深色" }).check({ force: true })
  await expect.poll(() => app.savedSettings()).toContain('"dark"')
})

for (const [appearance, name] of [
  ["light", "淺色"],
  ["dark", "深色"],
] as const) {
  test(`${name}視窗從打開到畫面出來，底色都一樣`, async ({ app }) => {
    const colors = await app.watchWindow(`視窗-${name}`)
    const page = await app.start({ appearance })
    await expect(page.getByText("登入 Beanfun")).toBeVisible()
    const seen = await colors()
    console.log(name, JSON.stringify(seen))
    const pageColor = await page.evaluate(() => {
      const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
      if (!canvas) throw new Error("no canvas")
      canvas.fillStyle = getComputedStyle(document.body).backgroundColor
      canvas.fillRect(0, 0, 1, 1)
      return canvas.getImageData(0, 0, 1, 1).data.slice(0, 3).join(",")
    })
    expect(seen.map((color) => color.rgb)).toEqual([pageColor])
  })
}
