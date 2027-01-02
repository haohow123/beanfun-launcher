import { GameCheck, GameState, LaunchResult } from "@bindings/launcher"

import { failWith, gamePath, login, never, serverStatus } from "./fakeBackend"
import { expect, test } from "./launcher"

test("遊戲執行中時，帳號卡片標示出來", async ({ launcher, page }) => {
  await launcher.open({ backend: { "launcher.GetGameState": () => new GameState({ running: true, lastUsedSid: "T9test0000000001" }) } })
  await expect(page.getByText("遊戲執行中")).toBeVisible()
  await launcher.shot("首頁-遊戲執行中")
})

test("沒辦法自動帶入時，顯示密碼讓使用者複製", async ({ launcher, page }) => {
  await launcher.open({ backend: { "launcher.LaunchAccount": () => new LaunchResult({ autoFilled: false, otp: "0000000000" }) } })
  await page.getByRole("button", { name: "進入遊戲" }).first().click()
  await expect(page.getByText("0000000000")).toBeVisible()
  await launcher.shot("首頁-手動貼上")
})

test("找不到遊戲時，可以直接前往設定", async ({ launcher, page }) => {
  await launcher.open({ backend: { "launcher.LaunchAccount": failWith("launcher: no game path") } })
  await page.getByRole("button", { name: "進入遊戲" }).first().click()
  await expect(page.getByRole("alert")).toHaveText("找不到遊戲執行檔，請到設定指定遊戲位置")
  await launcher.shot("首頁-啟動失敗")
  await page.getByRole("button", { name: "前往設定" }).click()
  await expect(page.getByRole("heading", { name: "設定", exact: true })).toBeVisible()
})

test("啟動失敗後再按一次，結果回來前錯誤留著", async ({ launcher, page }) => {
  let isRetrying = false
  const failOnce = (...args: unknown[]) => (isRetrying ? never(...args) : failWith("launcher: no game path")(...args))
  await launcher.open({ backend: { "launcher.LaunchAccount": failOnce, "launcher.SpawnGameClean": failOnce } })
  const play = page.getByRole("button", { name: "進入遊戲" }).first()
  await page.getByRole("button", { name: "啟動(可切換帳號)" }).click()
  await play.click()
  await expect(page.getByRole("alert")).toHaveCount(2)
  isRetrying = true
  await page.getByRole("button", { name: "啟動(可切換帳號)" }).click()
  await play.click()
  await expect(page.getByRole("button", { name: "啟動中…" })).toBeDisabled()
  await expect(page.getByText("進入中…")).toBeVisible()
  await expect(page.getByRole("alert")).toHaveCount(2)
  await launcher.shot("首頁-重試啟動中")
})

test("滿五個登入就不能再新增，群組可以收合", async ({ launcher, page }) => {
  await launcher.open({ backend: { "beanfun.ListLogins": () => ["1", "2", "3", "4", "5"].map((id) => login(id)) } })
  for (const id of ["1", "2", "3", "4", "5"]) await page.getByRole("button", { name: `收合 帳號 ${id}` }).click()
  await expect(page.getByRole("button", { name: "＋ 新增 Beanfun 帳號" })).toBeDisabled()
  await launcher.shot("首頁-五個登入")
})

test("改群組名稱", async ({ launcher, page }) => {
  await launcher.open({ backend: { "beanfun.RenameLogin": failWith("login name not saved") } })
  await page.getByRole("button", { name: "重新命名 bf***01" }).click()
  await page.getByLabel("群組名稱").fill("主帳號")
  await page.keyboard.press("Enter")
  await expect(page.getByText("名稱沒有存成功，請再試一次")).toBeVisible()
  await launcher.shot("首頁-改名失敗")
})

test("沒有遊戲帳號", async ({ launcher, page }) => {
  await launcher.open({ backend: { "beanfun.GetAccounts": () => [] } })
  await expect(page.getByText("找不到遊戲帳號")).toBeVisible()
  await launcher.shot("首頁-沒有遊戲帳號")
})

test("橫幅圖片載不到，伺服器關閉，設定有問題", async ({ launcher, page }) => {
  await launcher.open({
    banner: "fails",
    backend: {
      "maple.ServerStatus": () => serverStatus(false),
      "launcher.GamePath": () => gamePath({ detected: "", effective: "", check: new GameCheck({ problem: "no game path" }) }),
    },
  })
  await expect(page.getByText("伺服器關閉中")).toBeVisible()
  await expect(page.getByRole("button", { name: "設定（找不到遊戲執行檔）" })).toBeVisible()
  await launcher.shot("首頁-橫幅載不到")
})

test("伺服器狀態還不知道", async ({ launcher, page }) => {
  await launcher.open({ backend: { "maple.ServerStatus": never } })
  await expect(page.getByText("檢查中…")).toBeVisible()
  await launcher.shot("首頁-狀態檢查中")
})

test("相鄰的帳號之間有一條線", async ({ launcher, page }) => {
  await launcher.open({ backend: { "beanfun.ListLogins": () => ["1", "2", "3"].map((id) => login(id)) } })
  await expect(page.getByText("測試角色甲")).toHaveCount(3)
  const lines = page.locator("section div").filter({ has: page.getByRole("button", { name: /^收合 帳號/ }) })
  const widths = await lines.evaluateAll((groups) => groups.map((group) => getComputedStyle(group).borderTopWidth).filter((width) => width !== "0px"))
  expect(widths).toEqual(["1px", "1px"])
  await page.getByRole("button", { name: "收合 帳號 2" }).click()
  await page.getByRole("button", { name: "收合 帳號 3" }).click()
  await launcher.shot("首頁-多個帳號")
})

test("只有一個帳號時沒有線", async ({ launcher, page }) => {
  await launcher.open()
  await expect(page.getByText("測試角色甲")).toBeVisible()
  const lines = page.locator("section div").filter({ has: page.getByRole("button", { name: /^收合/ }) })
  const widths = await lines.evaluateAll((groups) => groups.map((group) => getComputedStyle(group).borderTopWidth))
  expect(new Set(widths)).toEqual(new Set(["0px"]))
})

test("讀不到遊戲帳號後按重試，錯誤那一塊留著", async ({ launcher, page }) => {
  let isRetrying = false
  await launcher.open({ backend: { "beanfun.GetAccounts": (...args) => (isRetrying ? never(...args) : failWith("boom")(...args)) } })
  await expect(page.getByRole("alert")).toContainText("讀不到遊戲帳號：")
  await launcher.shot("首頁-讀不到遊戲帳號")
  isRetrying = true
  await page.getByRole("button", { name: "重試", exact: true }).click()
  await expect(page.getByRole("button", { name: "重試中…" })).toBeDisabled()
  await expect(page.getByText("重新讀取遊戲帳號中…")).toBeVisible()
  await launcher.shot("首頁-重新讀取遊戲帳號中")
})
