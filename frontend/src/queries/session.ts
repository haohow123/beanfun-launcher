import { useQueryClient } from "@tanstack/react-query"
import { Events } from "@wailsio/runtime"
import { useSetAtom, useStore } from "jotai"
import { useEffect } from "react"

import { accountsQueryKey } from "@/queries/accounts"
import { loginsQueryKey } from "@/queries/logins"
import { resetQRQueries } from "@/queries/qrLogin"
import { addingLoginAtom, sessionEndNoticeAtom } from "@/state/auth"

// Must match beanfun.SessionEndedEvent in internal/beanfun/service.go.
const SESSION_ENDED_EVENT = "beanfun:session-ended"

function isSessionEndedPayload(data: unknown): data is { loginId: string; label: string } {
  return typeof data === "object" && data !== null && "loginId" in data && typeof data.loginId === "string" && "label" in data && typeof data.label === "string"
}

/** useSessionEndedBridge drops only the login keep-alive found logged out, and tells the user which one. */
export function useSessionEndedBridge() {
  const qc = useQueryClient()
  const store = useStore()
  const setNotice = useSetAtom(sessionEndNoticeAtom)
  useEffect(() => {
    return Events.On(SESSION_ENDED_EVENT, (e) => {
      if (!isSessionEndedPayload(e.data)) return
      const { loginId, label } = e.data
      qc.removeQueries({ queryKey: accountsQueryKey(loginId) })
      if (!store.get(addingLoginAtom)) resetQRQueries(qc)
      setNotice({ label })
      void qc.invalidateQueries({ queryKey: loginsQueryKey })
    })
  }, [qc, store, setNotice])
}
