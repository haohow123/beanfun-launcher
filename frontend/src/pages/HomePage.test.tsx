import { act, screen, waitFor, within } from "@testing-library/react"
import { CancellablePromise, Clipboard } from "@wailsio/runtime"
import { describe, expect, it, vi } from "vitest"

import { Account, LoginInfo, LoginService, QRState, QRStatus } from "@bindings/beanfun"
import { LauncherService, LaunchResult } from "@bindings/launcher"
import App from "@/App"
import { accountsQueryKey } from "@/queries/accounts"
import { loginsQueryKey } from "@/queries/logins"
import { renderWithProviders } from "@/test/render"
import { emitWailsEvent } from "@/test/wailsEvents"

const SESSION_ENDED_EVENT = "beanfun:session-ended"

const loginA = new LoginInfo({ id: "a", label: "帳號甲", name: "" })
const loginB = new LoginInfo({ id: "b", label: "帳號乙", name: "" })

const accountsByLogin: Record<string, Account[]> = {
  a: [new Account({ sid: "sid-a", ssn: "ssn-a", sname: "楓之谷甲" })],
  b: [new Account({ sid: "sid-b", ssn: "ssn-b", sname: "楓之谷乙" })],
}

function seedLogins(logins: LoginInfo[]) {
  vi.mocked(LoginService.ListLogins).mockResolvedValue(logins)
  vi.mocked(LoginService.GetAccounts).mockImplementation((id: string) => CancellablePromise.resolve(accountsByLogin[id] ?? []))
}

async function renderHome(logins: LoginInfo[]) {
  seedLogins(logins)
  const view = renderWithProviders(<App />)
  await screen.findByRole("button", { name: `收合 ${logins[0].label}` })
  return view
}

describe("HomePage login groups", () => {
  it("starts every group expanded and collapses one at a time", async () => {
    const { user } = await renderHome([loginA, loginB])

    expect(await screen.findByText("sid-a")).toBeVisible()
    expect(await screen.findByText("sid-b")).toBeVisible()

    await user.click(screen.getByRole("button", { name: "收合 帳號甲" }))

    expect(screen.getByText("sid-a").closest("[inert]")).not.toBeNull()
    expect(screen.getByText("sid-b").closest("[inert]")).toBeNull()
    expect(screen.getByRole("button", { name: "展開 帳號甲" })).toHaveAttribute("aria-expanded", "false")
    expect(screen.getByRole("button", { name: "收合 帳號乙" })).toHaveAttribute("aria-expanded", "true")
  })

  it("收合的群組內容留在 DOM 但設為 inert，展開後恢復", async () => {
    const { user } = await renderHome([loginA])
    const account = await screen.findByText("sid-a")
    const toggle = screen.getByRole("button", { name: "收合 帳號甲" })
    const body = document.getElementById(toggle.getAttribute("aria-controls") ?? "")
    expect(body).toContainElement(account)
    expect(body).toHaveClass("collapsible")
    expect(body).not.toHaveAttribute("inert")

    await user.click(toggle)

    expect(body).toContainElement(account)
    expect(body).toHaveAttribute("inert")
    expect(within(body!).getAllByRole("button", { name: "進入遊戲" })).toHaveLength(1)
    expect(toggle).toHaveAttribute("aria-expanded", "false")

    await user.click(screen.getByRole("button", { name: "展開 帳號甲" }))

    expect(body).toContainElement(account)
    expect(body).not.toHaveAttribute("inert")
    expect(toggle).toHaveAttribute("aria-expanded", "true")
  })

  it("removes only the login that ended and shows the notice", async () => {
    const { queryClient } = await renderHome([loginA, loginB])
    await screen.findByText("sid-b")
    expect(queryClient.getQueryData(accountsQueryKey("a"))).toBeDefined()
    expect(queryClient.getQueryData(accountsQueryKey("b"))).toBeDefined()
    const accountCallsForA = vi.mocked(LoginService.GetAccounts).mock.calls.filter(([id]) => id === "a").length

    seedLogins([loginA])
    await emitWailsEvent(SESSION_ENDED_EVENT, {
      loginId: "b",
      label: "帳號乙",
    })

    expect(await screen.findByText("帳號乙 的登入已失效")).toBeVisible()
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "收合 帳號乙" })).toBeNull()
    })
    expect(screen.getByRole("button", { name: "收合 帳號甲" })).toBeVisible()
    expect(screen.getByText("sid-a")).toBeVisible()
    expect(queryClient.getQueryData(accountsQueryKey("b"))).toBeUndefined()
    expect(queryClient.getQueryData(accountsQueryKey("a"))).toBeDefined()
    const accountCallsForAAfter = vi.mocked(LoginService.GetAccounts).mock.calls.filter(([id]) => id === "a").length
    expect(accountCallsForAAfter).toBe(accountCallsForA)
  })

  it("returns to the login page when the last login ends", async () => {
    await renderHome([loginA])
    await screen.findByText("sid-a")

    seedLogins([])
    await emitWailsEvent(SESSION_ENDED_EVENT, {
      loginId: "a",
      label: "帳號甲",
    })

    expect(await screen.findByRole("heading", { name: "登入 Beanfun" })).toBeVisible()
    expect(screen.queryByRole("button", { name: "收合 帳號甲" })).toBeNull()
  })
})

describe("登入清單讀取失敗", () => {
  it("第一次就讀不到時顯示錯誤和重試，不會跳到登入頁", async () => {
    vi.mocked(LoginService.ListLogins).mockRejectedValue(new Error("boom"))
    const { user } = renderWithProviders(<App />)

    expect(await screen.findByRole("alert")).toHaveTextContent("讀不到登入狀態：")
    expect(screen.queryByRole("heading", { name: "登入 Beanfun" })).toBeNull()
    expect(LoginService.StartQRLogin).not.toHaveBeenCalled()

    seedLogins([loginA])
    await user.click(screen.getByRole("button", { name: "重試" }))

    expect(await screen.findByRole("button", { name: "收合 帳號甲" })).toBeVisible()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("第一次讀不到之後按重試，讀取期間畫面不會變空白", async () => {
    vi.mocked(LoginService.ListLogins).mockRejectedValue(new Error("boom"))
    const { user } = renderWithProviders(<App />)
    await screen.findByRole("alert")

    vi.mocked(LoginService.ListLogins).mockReturnValue(new Promise(() => undefined) as never)
    await user.click(screen.getByRole("button", { name: "重試" }))

    expect(await screen.findByRole("button", { name: "重試中…" })).toBeDisabled()
    expect(screen.getByText("重新讀取登入狀態中…")).toBeVisible()
    expect(screen.queryByRole("heading", { name: "登入 Beanfun" })).toBeNull()
  })

  it("掃碼核准後讀不到登入清單時，登入頁顯示錯誤和重試", async () => {
    vi.mocked(LoginService.ListLogins).mockResolvedValueOnce([]).mockRejectedValue(new Error("boom"))
    vi.mocked(LoginService.QRStatusNow).mockResolvedValue(new QRState({ status: QRStatus.QRStatusApproved }))
    const { user } = renderWithProviders(<App />)

    expect(await screen.findByRole("alert")).toHaveTextContent("讀不到登入狀態：")
    expect(screen.getByRole("heading", { name: "登入 Beanfun" })).toBeVisible()

    seedLogins([loginA])
    await user.click(screen.getByRole("button", { name: "重試" }))

    expect(await screen.findByRole("button", { name: "收合 帳號甲" })).toBeVisible()
  })

  it("已有清單時重新讀取失敗，留在首頁並提示可以重試", async () => {
    const { user, queryClient } = await renderHome([loginA])
    await screen.findByText("sid-a")

    vi.mocked(LoginService.ListLogins).mockRejectedValue(new Error("boom"))
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: loginsQueryKey })
    })

    const hint = await screen.findByText(/登入狀態讀取失敗/)
    expect(screen.getByRole("button", { name: "收合 帳號甲" })).toBeVisible()
    expect(screen.getByText("sid-a")).toBeVisible()
    expect(screen.queryByRole("heading", { name: "登入 Beanfun" })).toBeNull()

    seedLogins([loginA])
    await user.click(within(hint.closest("output")!).getByRole("button", { name: "重試" }))

    await waitFor(() => expect(screen.queryByText(/登入狀態讀取失敗/)).toBeNull())
    expect(screen.getByText("sid-a")).toBeVisible()
  })
})

describe("遊戲帳號讀取失敗", () => {
  it("第一次就讀不到時顯示錯誤和重試", async () => {
    vi.mocked(LoginService.ListLogins).mockResolvedValue([loginA])
    vi.mocked(LoginService.GetAccounts).mockRejectedValue(new Error("boom"))
    const { user } = renderWithProviders(<App />)

    expect(await screen.findByRole("alert")).toHaveTextContent("讀不到遊戲帳號：")

    seedLogins([loginA])
    await user.click(screen.getByRole("button", { name: "重試" }))

    expect(await screen.findByText("sid-a")).toBeVisible()
  })

  it("第一次讀不到之後按重試，讀取期間錯誤那一塊留著", async () => {
    vi.mocked(LoginService.ListLogins).mockResolvedValue([loginA])
    vi.mocked(LoginService.GetAccounts).mockRejectedValue(new Error("boom"))
    const { user } = renderWithProviders(<App />)
    await screen.findByRole("alert")

    vi.mocked(LoginService.GetAccounts).mockReturnValue(new Promise(() => undefined) as never)
    await user.click(screen.getByRole("button", { name: "重試" }))

    expect(await screen.findByRole("button", { name: "重試中…" })).toBeDisabled()
    expect(screen.getByText("重新讀取遊戲帳號中…")).toBeVisible()
    expect(screen.queryByText("載入帳號中…")).toBeNull()
  })

  it("已有帳號時重新讀取失敗，帳號留在畫面上並提示可以重試", async () => {
    const { user, queryClient } = await renderHome([loginA])
    await screen.findByText("sid-a")

    vi.mocked(LoginService.GetAccounts).mockRejectedValue(new Error("boom"))
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: accountsQueryKey("a") })
    })

    const hint = await screen.findByText(/遊戲帳號讀取失敗/)
    expect(screen.getByText("sid-a")).toBeVisible()
    expect(screen.getByRole("button", { name: "進入遊戲" })).toBeVisible()

    await user.click(screen.getByRole("button", { name: "收合 帳號甲" }))
    expect(screen.getByText(/遊戲帳號讀取失敗/)).toBeVisible()
    expect(screen.getByText(/遊戲帳號讀取失敗/).closest("[inert]")).toBeNull()
    expect(screen.getByText("sid-a").closest("[inert]")).not.toBeNull()

    seedLogins([loginA])
    await user.click(within(hint.closest("output")!).getByRole("button", { name: "重試" }))

    await waitFor(() => expect(screen.queryByText(/遊戲帳號讀取失敗/)).toBeNull())
  })
})

describe("啟動失敗後再按一次", () => {
  const SPAWN_FAILED = "遊戲啟動失敗"
  const NO_GAME = "找不到遊戲執行檔，請到設定指定遊戲位置"

  it("進入遊戲：結果回來前錯誤留著，又失敗就換成新的，成功才拿掉", async () => {
    const launch = vi.mocked(LauncherService.LaunchAccount)
    launch.mockRejectedValue(new Error("no game path"))
    const { user } = await renderHome([loginA])
    const play = await screen.findByRole("button", { name: "進入遊戲" })
    await user.click(play)
    expect(await screen.findByRole("alert")).toHaveTextContent(NO_GAME)

    const second = Promise.withResolvers<LaunchResult>()
    launch.mockReturnValue(second.promise as never)
    await user.click(play)
    expect(await screen.findByText("進入中…")).toBeVisible()
    expect(screen.getByRole("alert")).toHaveTextContent(NO_GAME)
    expect(screen.getByRole("button", { name: "前往設定" })).toBeVisible()

    second.reject(new Error("failed to spawn game process"))
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(SPAWN_FAILED))

    launch.mockResolvedValue(new LaunchResult({ autoFilled: true }))
    await user.click(play)
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
  })

  it("進入另一個帳號時，不留前一個帳號的錯誤", async () => {
    const launch = vi.mocked(LauncherService.LaunchAccount)
    launch.mockRejectedValue(new Error("no game path"))
    const { user } = await renderHome([loginA, loginB])
    await screen.findByText("sid-b")
    const [playA, playB] = screen.getAllByRole("button", { name: "進入遊戲" })
    await user.click(playA)
    await screen.findByRole("alert")

    launch.mockReturnValue(new Promise(() => undefined) as never)
    await user.click(playB)

    expect(await screen.findByText("進入中…")).toBeVisible()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("手動貼上的密碼在再按一次時馬上拿掉", async () => {
    const launch = vi.mocked(LauncherService.LaunchAccount)
    launch.mockResolvedValue(new LaunchResult({ autoFilled: false, otp: "0000000000" }))
    const { user } = await renderHome([loginA])
    const play = await screen.findByRole("button", { name: "進入遊戲" })
    await user.click(play)
    await screen.findByText("0000000000")

    launch.mockReturnValue(new Promise(() => undefined) as never)
    await user.click(play)

    expect(await screen.findByText("進入中…")).toBeVisible()
    expect(screen.queryByText("0000000000")).toBeNull()
  })

  it("啟動(可切換帳號)：結果回來前錯誤留著，又失敗就換成新的，成功才拿掉", async () => {
    const spawn = vi.mocked(LauncherService.SpawnGameClean)
    spawn.mockRejectedValue(new Error("no game path"))
    const { user } = await renderHome([loginA])
    await user.click(screen.getByRole("button", { name: "啟動(可切換帳號)" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(NO_GAME)

    const second = Promise.withResolvers<void>()
    spawn.mockReturnValue(second.promise as never)
    await user.click(screen.getByRole("button", { name: "啟動(可切換帳號)" }))
    expect(await screen.findByRole("button", { name: "啟動中…" })).toBeDisabled()
    expect(screen.getByRole("alert")).toHaveTextContent(NO_GAME)

    second.reject(new Error("failed to spawn game process"))
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(SPAWN_FAILED))

    spawn.mockResolvedValue(undefined)
    await user.click(screen.getByRole("button", { name: "啟動(可切換帳號)" }))
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
  })
})

describe("HomePage adding a login", () => {
  it("cancels the QR login when going back from the add page", async () => {
    const { user } = await renderHome([loginA])

    await user.click(screen.getByRole("button", { name: "＋ 新增 Beanfun 帳號" }))
    const back = await screen.findByRole("button", { name: "← 返回" })
    expect(LoginService.CancelQRLogin).not.toHaveBeenCalled()

    await user.click(back)

    await waitFor(() => {
      expect(LoginService.CancelQRLogin).toHaveBeenCalledTimes(1)
    })
    expect(await screen.findByRole("button", { name: "收合 帳號甲" })).toBeVisible()
  })
})

describe("HomePage copy credentials", () => {
  it("copies the account and OTP through the Wails clipboard", async () => {
    const { user } = await renderHome([loginA])
    vi.mocked(LauncherService.GetOTP).mockResolvedValue("123456")

    await user.click(await screen.findByRole("button", { name: "複製帳密" }))

    expect(await screen.findByText("✓ 已複製")).toBeVisible()
    expect(Clipboard.SetText).toHaveBeenCalledWith("sid-a\n123456")
  })

  it("shows 複製失敗 when the clipboard write is rejected", async () => {
    const { user } = await renderHome([loginA])
    vi.mocked(LauncherService.GetOTP).mockResolvedValue("123456")
    vi.mocked(Clipboard.SetText).mockRejectedValue(new Error("denied"))
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined)

    await user.click(await screen.findByRole("button", { name: "複製帳密" }))

    expect(await screen.findByRole("button", { name: "複製失敗" })).toBeVisible()
    expect(Clipboard.SetText).toHaveBeenCalledTimes(1)
    expect(consoleError).toHaveBeenCalledWith("clipboard write failed:", expect.objectContaining({ message: "denied" }))
  })

  it("連續複製兩次會先清掉前一個計時器", async () => {
    const { user } = await renderHome([loginA])
    vi.mocked(LauncherService.GetOTP).mockResolvedValue("123456")
    const setTimeoutSpy = vi.spyOn(window, "setTimeout")
    const clearTimeoutSpy = vi.spyOn(window, "clearTimeout")

    await user.click(await screen.findByRole("button", { name: "複製帳密" }))
    await screen.findByText("✓ 已複製")
    const firstTimerId = setTimeoutSpy.mock.results.filter((_, i) => setTimeoutSpy.mock.calls[i][1] === 1500).at(-1)?.value
    await user.click(screen.getByRole("button", { name: "✓ 已複製" }))
    await waitFor(() => expect(Clipboard.SetText).toHaveBeenCalledTimes(2))

    expect(firstTimerId).toBeDefined()
    expect(clearTimeoutSpy).toHaveBeenCalledWith(firstTimerId)
  })

  it("離開頁面時會清掉複製回饋的計時器", async () => {
    const { user, unmount } = await renderHome([loginA])
    vi.mocked(LauncherService.GetOTP).mockResolvedValue("123456")
    const setTimeoutSpy = vi.spyOn(window, "setTimeout")
    const clearTimeoutSpy = vi.spyOn(window, "clearTimeout")

    await user.click(await screen.findByRole("button", { name: "複製帳密" }))
    await screen.findByText("✓ 已複製")
    const timerId = setTimeoutSpy.mock.results.filter((_, i) => setTimeoutSpy.mock.calls[i][1] === 1500).at(-1)?.value
    unmount()

    expect(clearTimeoutSpy).toHaveBeenCalledWith(timerId)
  })

  it("複製結果會透過 status 區域播報", async () => {
    const { user } = await renderHome([loginA])
    vi.mocked(LauncherService.GetOTP).mockResolvedValue("123456")

    await user.click(await screen.findByRole("button", { name: "複製帳密" }))

    await waitFor(() => expect(screen.getByText("已複製", { selector: "[aria-live]" })).toBeInTheDocument())
  })
})
