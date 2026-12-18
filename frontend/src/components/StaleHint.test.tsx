import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { StaleHint } from "@/components/StaleHint"

describe("StaleHint", () => {
  it("說出哪一項讀取失敗，按重試會呼叫 onRetry", async () => {
    const onRetry = vi.fn<() => void>()
    render(<StaleHint subject="登入清單" isFetching={false} onRetry={onRetry} />)

    expect(screen.getByRole("status")).toHaveTextContent("登入清單讀取失敗，顯示的是上次的資料")
    await userEvent.setup().click(screen.getByRole("button", { name: "重試" }))

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it("重新讀取時按鈕停用並顯示重試中", () => {
    render(<StaleHint subject="提示音" isFetching onRetry={vi.fn<() => void>()} />)

    expect(screen.getByRole("button", { name: "重試中…" })).toBeDisabled()
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull()
  })
})
