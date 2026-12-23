import { Channel, Chosen, Discord, ListKind, State, TaskOwner, Tasks, TestResult } from "@bindings/reminders"

import { check, customList, defaultList, failWith, overview } from "./fakeBackend"
import { expect, test } from "./launcher"

const OFFLINE = "reminders: could not download the preset: timeout"
const PROBLEM = "第 1 項：bogus 不是允許的欄位"
const FAKE_WEBHOOK = "https://discord.com/api/webhooks/1/fake"

test("第一次按顯示清單才下載，然後看到接下來 7 天", async ({ launcher, page }) => {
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
  await expect(page.getByRole("dialog", { name: "接下來 7 天" })).toBeVisible()
  await launcher.shot("提醒-接下來7天")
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

const otherTasks = () => overview({ tasks: new Tasks({ owner: TaskOwner.TasksOther, count: 3, times: ["00:00"] }) })

test("提醒關著但有其他排程時，只在設定用灰字說明", async ({ launcher, page }) => {
  await launcher.open({
    backend: {
      "reminders.State": () => new State({ ...defaultList, channel: Channel.ChannelOff }),
      "reminders.Overview": otherTasks,
    },
  })
  await page.getByRole("button", { name: /今天 3 個待辦/ }).click()
  await expect(page.getByText(/・不提醒$/)).toBeVisible()
  await expect(page.getByText("這台電腦另有")).toBeHidden()
  await launcher.shot("提醒-7天有其他排程")
  await page.getByRole("dialog", { name: "接下來 7 天" }).getByRole("button", { name: "設定" }).click()
  await expect(page.getByText("仍會照常發")).toBeVisible()
  await page.getByText("仍會照常發").scrollIntoViewIfNeeded()
  await launcher.shot("提醒-關著但有其他排程")
})

test("其他排程在發，而且清單沒更新成功", async ({ launcher, page }) => {
  await launcher.open({
    backend: {
      "reminders.State": () => new State({ ...defaultList, channel: Channel.ChannelWindows, updateError: OFFLINE }),
      "reminders.Overview": otherTasks,
    },
  })
  await page.getByRole("button", { name: /今天 3 個待辦/ }).click()
  await expect(page.getByText(/・由其他排程提醒$/)).toBeVisible()
  await expect(page.getByRole("button", { name: "重試" })).toBeVisible()
  await launcher.shot("提醒-7天清單沒更新")
})
