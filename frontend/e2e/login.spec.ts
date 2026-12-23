import { QRState, QRStatus } from "@bindings/beanfun"

import { failWith, login, never } from "./fakeBackend"
import { expect, test } from "./launcher"

const loggedOut = { "beanfun.ListLogins": () => [] }
const QR_CHANGED = "beanfun:qr-state-changed"

test("掃碼核准後進到首頁", async ({ launcher, page }) => {
  let isApproved = false
  await launcher.open({ backend: { "beanfun.ListLogins": () => (isApproved ? [login("a")] : []) } })
  await expect(page.getByAltText("登入 QR code")).toBeVisible()
  await launcher.shot("登入-等掃碼")

  isApproved = true
  await launcher.emit(QR_CHANGED, new QRState({ status: QRStatus.QRStatusApproved }))
  await expect(page.getByText("測試角色甲")).toBeVisible()
})

test("QR code 過期後可以重新產生", async ({ launcher, page }) => {
  await launcher.open({ backend: loggedOut })
  await expect(page.getByAltText("登入 QR code")).toBeVisible()
  await launcher.emit(QR_CHANGED, new QRState({ status: QRStatus.QRStatusExpired }))
  await expect(page.getByText("QR code 已過期")).toBeVisible()
  await launcher.shot("登入-QR過期")

  await page.getByRole("button", { name: "重新產生 QR code" }).click()
  await expect(page.getByText("用 Beanfun 手機 app 掃描")).toBeVisible()
  expect(launcher.calls.filter((call) => call === "beanfun.StartQRLogin")).toHaveLength(2)
})

test("QR code 產生中", async ({ launcher, page }) => {
  await launcher.open({ backend: { ...loggedOut, "beanfun.StartQRLogin": never } })
  await expect(page.getByText("產生 QR code 中…")).toBeVisible()
  await launcher.shot("登入-產生中")
})

test("QR code 產生失敗時說明原因", async ({ launcher, page }) => {
  await launcher.open({ backend: { ...loggedOut, "beanfun.StartQRLogin": failWith("ip temporarily blocked") } })
  await expect(page.getByText("beanfun 暫時鎖定此 IP，請稍後再試")).toBeVisible()
  await launcher.shot("登入-產生失敗")
})

test("新增帳號時可以返回首頁", async ({ launcher, page }) => {
  await launcher.open()
  await page.getByRole("button", { name: "＋ 新增 Beanfun 帳號" }).click()
  await expect(page.getByAltText("登入 QR code")).toBeVisible()
  await launcher.shot("登入-新增帳號")
  await page.getByRole("button", { name: "← 返回" }).click()
  await expect(page.getByText("測試角色甲")).toBeVisible()
  expect(launcher.calls).toContain("beanfun.CancelQRLogin")
})

test("登入失效時說明是哪個帳號", async ({ launcher, page }) => {
  let logins = [login("a", "bf***01")]
  await launcher.open({ backend: { "beanfun.ListLogins": () => logins } })
  await expect(page.getByText("測試角色甲")).toBeVisible()
  logins = []
  await launcher.emit("beanfun:session-ended", { loginId: "a", label: "bf***01" })
  await expect(page.getByText("bf***01 的登入已失效，請重新掃碼")).toBeVisible()
  await launcher.shot("登入-登入失效")
})
