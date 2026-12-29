import { type Page } from "@playwright/test"

import { Channel, Chosen, Discord, ListKind, State, TaskOwner, Tasks, TestResult } from "@bindings/reminders"

import { check, customList, defaultList, failWith, overview, reminderDay } from "./fakeBackend"
import { expect, test } from "./launcher"

const OFFLINE = "reminders: could not download the preset: timeout"
const PROBLEM = "第 1 項：bogus 不是允許的欄位"
const FAKE_WEBHOOK = "https://discord.com/api/webhooks/1/fake"

test("第一次按顯示清單才下載，然後看到近期提醒", async ({ launcher, page }) => {
  let state = new State()
  await launcher.open({
    backend: {
      "reminders.State": () => state,
      "reminders.UseDefaultList": () => {
        state = new State(defaultList)
      },
    },
  })
  const show = page.getByRole("button", { name: "顯示清單" })
  await expect(show).toBeVisible()
  await launcher.shot("提醒-首頁第一次")
  expect(launcher.calls).not.toContain("reminders.UseDefaultList")
  expect(launcher.calls).not.toContain("reminders.Overview")

  await show.click()
  await page.getByRole("button", { name: /今天 3 個待辦/ }).click()
  await expect(page.getByRole("dialog", { name: "近期提醒" })).toBeVisible()
  await launcher.shot("提醒-近期提醒")
})

async function openUpcoming(page: Page) {
  await page.locator("#reminder-card").click()
  return page.getByRole("dialog", { name: "近期提醒" })
}

function widthOutsideTheWindow(page: Page) {
  return page.getByRole("dialog").evaluate((dialog) => {
    const rights = [...dialog.querySelectorAll("*")].map((element) => element.getBoundingClientRect().right)
    const scrollers = [...dialog.children].map((element) => element.scrollWidth - element.clientWidth)
    return Math.max(...scrollers, ...rights.map((right) => right - dialog.clientWidth), 0)
  })
}

test("近期提醒先看到今天的待辦，兩個星期天都在兩週內，看全部才有更遠的", async ({ launcher, page }) => {
  await launcher.open(reminderDay("2026-12-30 10:00"))
  const dialog = await openUpcoming(page)
  await expect(dialog.getByRole("region", { name: "今天的待辦" }).getByRole("listitem")).toHaveCount(11)
  expect(await widthOutsideTheWindow(page)).toBe(0)
  await launcher.shot("提醒-近期提醒1230")

  const secondSunday = dialog.getByText("1/10（日）")
  await expect(dialog.getByText("星期天楓之谷")).toHaveCount(2)
  await secondSunday.evaluate((label) => label.scrollIntoView({ block: "center" }))
  await expect(secondSunday).toBeInViewport()
  await launcher.shot("提醒-近期提醒1230第二個星期天")

  await expect(dialog.getByText("4/06（二）")).toBeHidden()
  await dialog.getByRole("button", { name: "看全部" }).click()
  await expect(dialog.getByRole("heading", { name: "全部活動" })).toBeVisible()
  await expect(dialog.getByText("4/06（二）")).toBeVisible()
  expect(await widthOutsideTheWindow(page)).toBe(0)
  await page.setViewportSize({ width: 480, height: 1240 })
  await launcher.shot("提醒-近期提醒1230看全部")
})

test("首頁放不下的待辦在同一行截斷", async ({ launcher, page }) => {
  await launcher.open(reminderDay("2026-12-30 10:00"))
  await expect(page.getByText("今天 1 個活動、11 個待辦")).toBeVisible()
  await launcher.shot("提醒-首頁1230")
})

test("首頁一行一件事：1/12 有三個活動和兩個待辦", async ({ launcher, page }) => {
  await launcher.open(reminderDay("2027-01-12 10:00"))
  await expect(page.getByText("今天 3 個活動、2 個待辦")).toBeVisible()
  await launcher.shot("提醒-首頁0112")
})

test("首頁今天沒有活動時，寫下一個有活動的日子", async ({ launcher, page }) => {
  await launcher.open(reminderDay("2027-01-02 10:00"))
  await expect(page.getByText("今天 2 個待辦")).toBeVisible()
  await expect(page.getByText("明天 星期天楓之谷")).toBeVisible()
  await launcher.shot("提醒-首頁0102")
})

test("近期沒有提醒時說明怎麼新增", async ({ launcher, page }) => {
  await launcher.open({ backend: { "reminders.Overview": () => overview({ check: check({ preview: [], events: [] }) }) } })
  await expect(page.getByText("點開看怎麼新增")).toBeVisible()
  await launcher.shot("提醒-首頁近期沒有提醒")
  await expect((await openUpcoming(page)).getByText("近期沒有提醒")).toBeVisible()
  await launcher.shot("提醒-近期沒有提醒")
})

test("下載失敗時說明原因，可以重試", async ({ launcher, page }) => {
  await launcher.open({
    backend: {
      "reminders.State": () => new State({ list: ListKind.ListDefault, updateError: OFFLINE }),
      "reminders.UseDefaultList": failWith(OFFLINE),
    },
  })
  await expect(page.getByRole("button", { name: /重試/ })).toBeVisible()
  await launcher.shot("提醒-首頁沒下載到")
  await launcher.openSettings("活動與提醒")
  await expect(page.getByRole("region", { name: "清單" }).getByText("還沒下載到清單")).toBeVisible()
  await launcher.shot("提醒-設定沒下載到")
})

test("停用後回到還沒有清單，提醒不能選", async ({ launcher, page }) => {
  let state = new State({ ...defaultList, channel: Channel.ChannelWindows })
  await launcher.open({
    backend: {
      "reminders.State": () => state,
      "reminders.StopDefaultList": () => {
        state = new State({ list: ListKind.ListNone, channel: Channel.ChannelWindows })
      },
    },
  })
  await launcher.openSettings("活動與提醒")
  await launcher.shot("提醒-設定預設清單")
  await page.getByRole("button", { name: "停用" }).click()
  await expect(page.getByText("還沒有清單。")).toBeVisible()
  await expect(page.getByRole("radio", { name: "Windows 通知" })).toBeChecked()
  for (const name of ["關", "Windows 通知", "Discord"]) await expect(page.getByRole("radio", { name })).toBeDisabled()
  await launcher.shot("提醒-設定沒有清單")
})

test("選到有問題的檔案時，繼續用原本的清單", async ({ launcher, page }) => {
  let state = new State(customList)
  await launcher.open({
    backend: {
      "dialog.OpenFile": () => "D:\\bad.json",
      "reminders.State": () => state,
      "reminders.Choose": () => {
        state = new State({ ...customList, refused: [PROBLEM] })
        return new Chosen({ check: check({ ok: false, errors: [PROBLEM] }) })
      },
    },
  })
  await launcher.openSettings("活動與提醒")
  await page.getByRole("button", { name: "重新選擇…" }).click()
  await expect(page.getByText("新選的檔案有 1 個問題，沒有套用")).toBeVisible()
  await expect(page.getByRole("button", { name: "重新選擇…" })).toBeEnabled()
  await launcher.shot("提醒-設定檔案有問題")
})

test("Discord 設定預設不顯示 webhook", async ({ launcher, page }) => {
  await launcher.open({
    backend: {
      "reminders.State": () => new State({ ...customList, channel: Channel.ChannelDiscord, hasWebhook: true }),
      "reminders.Discord": () => new Discord({ webhook: FAKE_WEBHOOK }),
      "reminders.SendTest": () => new TestResult({ ok: false, channel: Channel.ChannelDiscord, reason: "webhook_gone", status: 404 }),
    },
  })
  await launcher.openSettings("活動與提醒")
  await expect(page.getByLabel("Webhook 網址", { exact: true })).toHaveAttribute("type", "password")
  await page.getByLabel(/身分組 ID/).fill("123456789012345678")
  await page.getByRole("button", { name: "發送測試訊息" }).click()
  await expect(page.getByText("Discord 找不到這個 webhook")).toBeVisible()
  await page.getByText("Discord 找不到這個 webhook").scrollIntoViewIfNeeded()
  await launcher.shot("提醒-設定Discord")
})

test("提醒關著但有其他排程時，在設定用灰字說明", async ({ launcher, page }) => {
  await launcher.open({
    backend: {
      "reminders.State": () => new State({ ...defaultList, channel: Channel.ChannelOff }),
      "reminders.Overview": () => overview({ tasks: new Tasks({ owner: TaskOwner.TasksOther, count: 3, times: ["00:00"] }) }),
    },
  })
  await launcher.openSettings("活動與提醒")
  await expect(page.getByText("仍會照常發")).toBeVisible()
  await page.getByText("仍會照常發").scrollIntoViewIfNeeded()
  await launcher.shot("提醒-關著但有其他排程")
})
