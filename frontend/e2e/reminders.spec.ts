import { type Page } from "@playwright/test"

import { Channel, CheckResult, Chosen, Discord, ListKind, State, TaskOwner, Tasks, TestResult } from "@bindings/reminders"

import reminderDays from "@/test/reminderDays.json" with { type: "json" }

import { check, customList, defaultList, failWith, never, overview, reminderDay, reminderJanuaryDay, reminderPeriodDay } from "./fakeBackend"
import { expect, test } from "./launcher"

const OFFLINE = "reminders: could not download the preset: timeout"
const PROBLEM = "第 1 項：bogus 不是允許的欄位"
const MANY_PROBLEMS = [PROBLEM, "第 2 項：every 不是允許的欄位", "第 1 個活動：repeat 不是允許的欄位", "設定檔：schema 不是允許的欄位"]
const REFUSED = "reminders: the scripts refuse the new default list"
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
  await page.getByRole("button", { name: /今天的待辦 0\/3/ }).click()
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

test("舊寫法的清單：近期提醒先看到今天的待辦，活動照日期排，看全部才有兩週之後的", async ({ launcher, page }) => {
  await launcher.open(reminderDay("2026-12-30 10:00"))
  const dialog = await openUpcoming(page)
  await expect(dialog.getByRole("region", { name: /^今天的待辦/ }).getByRole("checkbox")).toHaveCount(11)
  expect(await widthOutsideTheWindow(page)).toBe(0)
  await launcher.shot("提醒-近期提醒1230")

  const coming = dialog.getByRole("region", { name: "接下來兩週" })
  await expect(coming.getByText("星期天楓之谷")).toHaveCount(2)
  await expect(dialog.getByText("4/06（二）")).toBeHidden()
  await coming.getByRole("button", { name: "看全部" }).click()
  await expect(dialog.getByRole("heading", { name: "接下來的活動" })).toBeVisible()
  await expect(dialog.getByRole("heading", { name: "兩週之後" })).toBeVisible()
  await expect(dialog.getByText("4/06（二）")).toBeVisible()
  expect(await widthOutsideTheWindow(page)).toBe(0)
  await page.setViewportSize({ width: 480, height: 1240 })
  await launcher.shot("提醒-近期提醒1230看全部")
})

const REAL_SCROLLBAR_WIDTH = 15

function takeScrollbarWidth(page: Page) {
  return page.addStyleTag({ content: `dialog [tabindex='-1'] { padding-right: ${REAL_SCROLLBAR_WIDTH}px }` })
}

test("12/31 打開就看得到進行中的活動和接下來的前幾天", async ({ launcher, page }) => {
  await launcher.open(reminderJanuaryDay("2026-12-31 10:00"))
  await takeScrollbarWidth(page)
  const dialog = await openUpcoming(page)
  const ongoing = dialog.getByRole("region", { name: "進行中的活動" })
  const coming = dialog.getByRole("region", { name: "接下來兩週" })
  await expect(dialog.getByRole("region", { name: /^今天的待辦/ }).getByRole("checkbox")).toHaveCount(7)
  await expect(ongoing.getByRole("term")).toHaveText(["今天開始"])
  await expect(ongoing.getByRole("definition")).toHaveText(["狂信者的資格（貝蘿娜）到 1/26（二）"])
  await expect(coming.getByRole("term")).toHaveText(["明天", "1/03（日）", "1/10（日）", "1/13（三）"])
  await expect(ongoing).toBeInViewport({ ratio: 1 })
  await expect(coming.getByText("派對樂園")).toBeInViewport({ ratio: 1 })
  await expect(coming.getByRole("term").filter({ hasText: "1/03（日）" })).toBeInViewport({ ratio: 1 })
  expect(await widthOutsideTheWindow(page)).toBe(0)
  await launcher.shot("提醒-近期提醒1231")

  await ongoing.getByRole("button", { name: "看全部 6 個" }).click()
  await expect(ongoing.getByRole("term")).toHaveText(["今天開始", "剩 12 天", "剩 12 天", "剩 26 天", "剩 54 天", "剩 96 天"])
  await expect(ongoing.getByRole("button", { name: "只看 7 天內" })).toHaveAttribute("aria-expanded", "true")
  expect(await widthOutsideTheWindow(page)).toBe(0)
  await page.setViewportSize({ width: 480, height: 1240 })
  await launcher.shot("提醒-近期提醒1231看全部")
})

test("1/01 沒有七天內結束的活動時，寫幾個進行中和最快哪天結束", async ({ launcher, page }) => {
  await launcher.open(reminderJanuaryDay("2027-01-01 10:00"))
  const dialog = await openUpcoming(page)
  await expect(dialog.getByText("6 個活動進行中，最快 1/12（二）結束")).toBeVisible()
  await expect(dialog.getByRole("region", { name: "接下來兩週" }).getByRole("definition").first()).toHaveText("派對樂園18:00 開始，到 1/03（日）20:30")
  await launcher.shot("提醒-近期提醒0101")
})

test("1/02 派對樂園明天結束，打開就看得到", async ({ launcher, page }) => {
  await launcher.open(reminderJanuaryDay("2027-01-02 10:00"))
  await takeScrollbarWidth(page)
  const dialog = await openUpcoming(page)
  const ongoing = dialog.getByRole("region", { name: "進行中的活動" })
  const coming = dialog.getByRole("region", { name: "接下來兩週" })
  await expect(ongoing.getByRole("term")).toHaveText(["明天結束"])
  await expect(ongoing.getByRole("definition")).toHaveText(["派對樂園到 1/03（日）20:30"])
  await expect(coming.getByRole("term")).toHaveText(["明天", "1/10（日）", "1/13（三）", "1/15（五）"])
  await expect(ongoing).toBeInViewport({ ratio: 1 })
  await expect(coming.getByRole("term").filter({ hasText: "1/10（日）" })).toBeInViewport({ ratio: 1 })
  expect(await widthOutsideTheWindow(page)).toBe(0)
  await launcher.shot("提醒-近期提醒0102")
})

for (const [at, shot, label, ongoingTerms] of [
  ["2026-12-31 10:00", "1231", "1/15（五）", ["今天開始"]],
  ["2027-01-02 10:00", "0102", "1/29（五）", ["明天結束"]],
] as const) {
  test(`${shot} 按接下來的看全部才看到兩週之後 ${label} 的派對樂園`, async ({ launcher, page }) => {
    await launcher.open(reminderJanuaryDay(at))
    const dialog = await openUpcoming(page)
    const ongoing = dialog.getByRole("region", { name: "進行中的活動" })
    const coming = dialog.getByRole("region", { name: "接下來兩週" })
    await expect(ongoing.getByRole("term")).toHaveText([...ongoingTerms])
    const withinTwoWeeks = await coming.locator("dl").first().innerText()
    await expect(dialog.getByText(label)).toHaveCount(0)
    await expect(coming.getByRole("button", { name: "看全部" })).toHaveAttribute("aria-expanded", "false")

    await coming.getByRole("button", { name: "看全部" }).click()
    const all = dialog.getByRole("region", { name: "接下來的活動" })
    await expect(all.getByRole("heading", { name: "兩週之後" })).toBeVisible()
    await expect(all.locator("dl").last().getByRole("term")).toHaveText([label])
    await expect(all.locator("dl").last().getByRole("definition")).toHaveText(/^派對樂園18:00 開始，到 1\/(17|31)（日）20:30$/)
    expect(await all.locator("dl").first().innerText()).toBe(withinTwoWeeks)
    await expect(ongoing.getByRole("term")).toHaveText([...ongoingTerms])
    expect(await widthOutsideTheWindow(page)).toBe(0)
    await page.setViewportSize({ width: 480, height: 1240 })
    await launcher.shot(`提醒-近期提醒${shot}接下來看全部`)
  })
}

test("1/03 派對樂園今天結束，星期天楓之谷在接下來的今天", async ({ launcher, page }) => {
  await launcher.open(reminderJanuaryDay("2027-01-03 10:00"))
  const dialog = await openUpcoming(page)
  await expect(dialog.getByRole("region", { name: "進行中的活動" }).getByRole("definition")).toHaveText(["派對樂園到 20:30"])
  await expect(dialog.getByRole("region", { name: "接下來兩週" }).getByRole("term").first()).toHaveText("今天")
  await launcher.shot("提醒-近期提醒0103")
})

const FIVE_DONE = ["每日/怪公/Happy Day簽到", "週王", "賣結晶石", "神祕氣息", "史詩副本"]

test("12/30 勾了 5 個：近期提醒和首頁都寫 5/11，再勾一個馬上變", async ({ launcher, page }) => {
  await launcher.open(reminderDay("2026-12-30 10:00", FIVE_DONE))
  await expect(page.getByText("今天的待辦 5/11")).toBeVisible()

  const dialog = await openUpcoming(page)
  await expect(dialog.getByRole("heading", { name: "今天的待辦 5/11" })).toBeVisible()
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(5)
  expect(await widthOutsideTheWindow(page)).toBe(0)
  await launcher.shot("提醒-近期提醒1230勾5個")

  await dialog.getByText("師徒商店").click()
  await expect(dialog.getByRole("heading", { name: "今天的待辦 6/11" })).toBeVisible()
  await dialog.getByRole("button", { name: "返回" }).click()
  await expect(page.locator("#reminder-card").getByText("今天的待辦 6/11")).toBeVisible()
})

test("勾選存不進去時還原那一項，標題下面寫原因", async ({ launcher, page }) => {
  const day = reminderDay("2026-12-30 10:00", FIVE_DONE)
  await launcher.open({ ...day, backend: { ...day.backend, "reminders.SetTaskDone": failWith("settings: not saved: disk full") } })
  const dialog = await openUpcoming(page)
  await dialog.getByText("師徒商店").click()
  await expect(dialog.getByRole("region", { name: /^今天的待辦/ }).getByRole("alert")).toHaveText("設定沒有存成功，請再試一次")
  await expect(dialog.getByRole("checkbox", { name: "師徒商店" })).not.toBeChecked()
  await expect(dialog.getByRole("heading", { name: "今天的待辦 5/11" })).toBeVisible()
  await launcher.shot("提醒-近期提醒勾選存不進去")
})

test("週六兔兔樂園進行中：首頁不寫活動，近期提醒列在進行中，下一次在接下來", async ({ launcher, page }) => {
  await launcher.open(reminderPeriodDay("2027-01-02 10:00"))
  await expect(page.getByText("今天的待辦 0/2")).toBeVisible()
  await expect(page.locator("#reminder-card")).not.toContainText("兔兔樂園")
  await launcher.shot("提醒-首頁0102兔兔樂園進行中")

  const dialog = await openUpcoming(page)
  const ongoing = dialog.getByRole("region", { name: "進行中的活動" })
  await expect(ongoing.getByRole("term")).toHaveText(["明天結束"])
  await expect(ongoing.getByRole("definition")).toHaveText(["兔兔樂園到 1/03（日）20:30"])
  await expect(dialog.getByRole("region", { name: "接下來兩週" }).getByRole("definition").last()).toHaveText("兔兔樂園18:00 開始，到 1/17（日）20:30")
  await expect(dialog.getByText("4/06（二）")).toBeHidden()
  expect(await widthOutsideTheWindow(page)).toBe(0)
  await launcher.shot("提醒-近期提醒0102兔兔樂園進行中")

  await ongoing.getByRole("button", { name: /^看全部 \d+ 個$/ }).click()
  await expect(ongoing.getByText("到 4/06（二）；挑戰者硬幣/幸運票券花完、階級獎勵領完")).toBeVisible()
  expect(await widthOutsideTheWindow(page)).toBe(0)
  await page.setViewportSize({ width: 480, height: 1240 })
  await launcher.shot("提醒-近期提醒0102看全部")
})

test("週日 21:00 兔兔樂園結束後，還留在進行中", async ({ launcher, page }) => {
  await launcher.open(reminderPeriodDay("2027-01-03 21:00"))
  await expect(page.getByText("今天的待辦 0/3")).toBeVisible()
  const dialog = await openUpcoming(page)
  const ongoing = dialog.getByRole("region", { name: "進行中的活動" })
  await expect(ongoing.getByRole("term").first()).toHaveText("今天結束")
  await expect(ongoing.getByRole("definition").first()).toHaveText("兔兔樂園到 20:30")
  await launcher.shot("提醒-近期提醒0103兔兔樂園最後一天")
})

const HOME_STATES = [
  { name: "待辦沒做完", at: "2026-12-30 10:00", ticked: FIVE_DONE, title: "今天的待辦 5/11" },
  { name: "待辦都完成", at: "2027-01-02 10:00", ticked: ["每日/怪公/Happy Day簽到", "羊群牧場：收集羊毛球"], title: "今天的待辦都完成了" },
  { name: "今天沒有待辦", at: "2027-01-02 10:00", ticked: [], title: "今天沒有待辦" },
] as const

function homeState({ name, at, ticked }: (typeof HOME_STATES)[number], channel: Channel) {
  const day = reminderDay(at, [...ticked], channel)
  if (name !== "今天沒有待辦") return day
  return {
    ...day,
    backend: { ...day.backend, "reminders.Overview": () => overview({ check: CheckResult.createFrom({ ok: true, ...reminderDays[at], preview: [] }) }) },
  }
}

function outsideTheWindow(page: Page) {
  return page.locator("#reminder-card").evaluate((card) => {
    let scroller = card.parentElement
    while (scroller && getComputedStyle(scroller).overflowY !== "auto") scroller = scroller.parentElement
    if (!scroller) throw new Error("the home page has no scroller")
    return { right: scroller.scrollWidth - scroller.clientWidth, bottom: scroller.scrollHeight - scroller.clientHeight }
  })
}

for (const [bell, channel] of [
  ["鈴鐺開", Channel.ChannelWindows],
  ["鈴鐺關", Channel.ChannelOff],
] as const) {
  test(`首頁卡片三種狀態一樣高，只寫待辦：${bell}`, async ({ launcher, page }) => {
    const heights: number[] = []
    let shown = homeState(HOME_STATES[0], channel)
    const handler = (method: string) => () => shown.backend[method]?.()
    await launcher.open({ now: shown.now, backend: { "reminders.State": handler("reminders.State"), "reminders.Overview": handler("reminders.Overview") } })
    for (const state of HOME_STATES) {
      shown = homeState(state, channel)
      await page.clock.setFixedTime(shown.now)
      await page.reload()
      const card = page.locator("#reminder-card")
      await expect(card.getByText(state.title, { exact: true })).toBeVisible()
      await expect(card.getByText("看進行中和接下來的活動")).toBeVisible()
      await expect(card).not.toContainText(/個活動|星期天楓之谷|商人團/)
      await expect(card).toHaveAccessibleName(channel === Channel.ChannelOff ? /目前不會發提醒/ : /^(?!.*目前不會發提醒)/)
      expect(await outsideTheWindow(page)).toEqual({ right: 0, bottom: 0 })
      heights.push((await card.boundingBox())?.height ?? 0)
      await launcher.shot(`提醒-首頁${state.name}${bell}`)
    }
    expect(new Set(heights).size).toBe(1)
  })
}

test("首頁待辦很多時在同一行截斷，標題完整，卡片跟讀取中一樣高", async ({ launcher, page }) => {
  const day = reminderDay("2026-12-30 10:00")
  const loaded = Promise.withResolvers<unknown>()
  await launcher.open({ ...day, backend: { ...day.backend, "reminders.Overview": () => loaded.promise } })
  const card = page.locator("#reminder-card")
  await expect(card.getByText("讀取中…")).toBeVisible()
  const loading = await card.boundingBox()
  await launcher.shot("提醒-首頁讀取中")

  loaded.resolve(day.backend["reminders.Overview"]?.())
  const title = card.getByText("今天的待辦 0/11", { exact: true })
  await expect(title).toBeVisible()
  expect(await title.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
  const rest = card.getByText(/^每日.*・/)
  expect(await rest.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0)
  const [titleBox, restBox] = [await title.boundingBox(), await rest.boundingBox()]
  expect(restBox?.y).toBeGreaterThanOrEqual(titleBox?.y ?? 0)
  expect((restBox?.y ?? 0) + (restBox?.height ?? 0)).toBeLessThanOrEqual((titleBox?.y ?? 0) + (titleBox?.height ?? 0))
  expect(restBox?.x).toBe((titleBox?.x ?? 0) + (titleBox?.width ?? 0) + 12)
  expect(await outsideTheWindow(page)).toEqual({ right: 0, bottom: 0 })
  expect(await card.boundingBox()).toEqual(loading)
  await launcher.shot("提醒-首頁待辦很多")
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

test("換成預設清單失敗後按重試，結果回來前說明留著", async ({ launcher, page }) => {
  let isRetrying = false
  await launcher.open({
    backend: {
      "reminders.State": () => new State(customList),
      "reminders.UseDefaultList": (...args) => (isRetrying ? never(...args) : failWith(OFFLINE)(...args)),
    },
  })
  await launcher.openSettings("活動與提醒")
  const list = page.getByRole("region", { name: "清單" })
  await list.getByText("預設清單", { exact: true }).click()
  const banner = list.getByRole("alert").filter({ hasText: "預設清單沒有套用：連不上網路，或清單的網頁暫時有問題。" })
  await expect(banner).toBeVisible()
  isRetrying = true
  await banner.getByRole("button", { name: "重試" }).click()
  await expect(banner.getByRole("button", { name: "重試中…" })).toBeDisabled()
  await banner.scrollIntoViewIfNeeded()
  await launcher.shot("提醒-預設清單重試中")
})

test("新清單這一版用不了、還沒下載過時，首頁的重試換成開啟下載頁", async ({ launcher, page }) => {
  let opened = 0
  await launcher.open({
    backend: {
      "reminders.State": () => new State({ list: ListKind.ListDefault, updateError: REFUSED }),
      "reminders.OpenReleases": () => {
        opened += 1
      },
    },
  })
  await expect(page.getByRole("alert").filter({ hasText: "新的清單這一版 launcher 用不了。" })).toBeVisible()
  await expect(page.getByRole("button", { name: "重試" })).toHaveCount(0)
  await page.getByRole("button", { name: "開啟下載頁" }).click()
  await expect.poll(() => opened).toBe(1)
  await launcher.shot("提醒-首頁新清單用不了")
  await launcher.openSettings("活動與提醒")
  await expect(page.getByRole("region", { name: "清單" }).getByRole("button", { name: "開啟下載頁" })).toBeVisible()
  await launcher.shot("提醒-設定新清單用不了沒下載過")
})

test("新清單這一版用不了、舊清單還在用時，設定裡重試換成開啟下載頁", async ({ launcher, page }) => {
  await launcher.open({
    backend: { "reminders.State": () => new State({ ...defaultList, updatedAt: "2026-12-21 08:10", updateError: REFUSED }) },
  })
  await launcher.openSettings("活動與提醒")
  const list = page.getByRole("region", { name: "清單" })
  await expect(list.getByText("清單是 12/21 的，今天沒更新成功：新的清單這一版 launcher 用不了。")).toBeVisible()
  await expect(list.getByRole("button", { name: "開啟下載頁" })).toBeVisible()
  await expect(list.getByRole("button", { name: "重試" })).toHaveCount(0)
  await expect(list.getByRole("button", { name: "立即更新" })).toBeEnabled()
  await launcher.shot("提醒-設定新清單用不了")
})

test("使用中的預設清單沒通過檢查時，先請使用者更新，再提開啟下載頁", async ({ launcher, page }) => {
  await launcher.open({
    backend: { "reminders.Overview": () => overview({ check: check({ ok: false, errors: [PROBLEM] }) }) },
  })
  await launcher.openSettings("活動與提醒")
  const problems = page.getByRole("alert").filter({ hasText: "目前的清單有 1 個問題" })
  await expect(problems).toContainText("先按「立即更新」。還是不行，可能是這一版 launcher 太舊。")
  await expect(problems.getByRole("button", { name: "開啟下載頁" })).toBeVisible()
  await launcher.shot("提醒-設定預設清單有問題")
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
        state = new State({ ...customList, refused: MANY_PROBLEMS })
        return new Chosen({ check: check({ ok: false, errors: MANY_PROBLEMS }) })
      },
    },
  })
  await launcher.openSettings("活動與提醒")
  await page.getByRole("button", { name: "重新選擇…" }).click()
  const problems = page.getByRole("alert").filter({ hasText: "新選的檔案有 4 個問題，沒有套用" })
  await expect(problems).toContainText("如果剛從網頁下載的檔案也不行，可能是這一版 launcher 太舊。")
  await expect(problems.getByRole("button", { name: "開啟網頁修正" })).toBeVisible()
  await expect(problems.getByRole("button", { name: "開啟下載頁" })).toBeVisible()
  await expect(page.getByRole("button", { name: "重新選擇…" })).toBeEnabled()
  await problems.scrollIntoViewIfNeeded()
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
