import { useState } from "react"

export function useLastSettled<T>(current: T, isPending: boolean): T {
  const [settled, setSettled] = useState(current)
  if (isPending) return settled
  if (!Object.is(settled, current)) setSettled(current)
  return current
}
