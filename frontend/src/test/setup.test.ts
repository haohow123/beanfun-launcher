import { Events } from "@wailsio/runtime"
import { expect, it, vi } from "vitest"

const running = vi.hoisted(() => {
  const ids = new Set<unknown>()
  const { setInterval, clearInterval } = globalThis
  vi.stubGlobal("setInterval", (...args: Parameters<typeof setInterval>) => {
    const id = setInterval(...args)
    ids.add(id)
    return id
  })
  vi.stubGlobal("clearInterval", (id: Parameters<typeof clearInterval>[0]) => {
    ids.delete(id)
    clearInterval(id)
  })
  return ids
})

it("載入 Wails runtime 後沒有留下計時器，測試結束才不會報 window is not defined", () => {
  expect(Events.On).toBeDefined()
  expect(running.size).toBe(0)
})
