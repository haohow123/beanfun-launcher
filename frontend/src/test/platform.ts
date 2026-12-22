import { vi } from "vitest"

export function stubPlatform(value: "Win32" | "MacIntel" | "Linux x86_64") {
  vi.spyOn(window.navigator, "platform", "get").mockReturnValue(value)
}
