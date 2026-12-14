import { screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { Hero } from "@/components/layout/Hero"
import { renderWithProviders } from "@/test/render"

describe("Hero 的深色範圍", () => {
  it("圖上的字和按鈕固定用深色", () => {
    renderWithProviders(<Hero />)
    expect(screen.getByTestId("hero-on-image")).toHaveClass("scheme-dark")
    expect(screen.getByRole("heading", { name: /MapleStory/ }).closest(".scheme-dark")).not.toBeNull()
  })

  // 淺色主題下底部漸層曾經被包進 scheme-dark，接到頁面的地方變成一條深色帶。
  it("底部漸層跟著頁面的主題，不在 scheme-dark 裡", () => {
    renderWithProviders(<Hero />)
    expect(screen.getByTestId("hero-fade").closest(".scheme-dark")).toBeNull()
  })
})
