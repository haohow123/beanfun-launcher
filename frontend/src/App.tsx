import { type UseQueryResult, useQueryClient } from "@tanstack/react-query"
import { useAtom, useAtomValue } from "jotai"

import { LoginService, type LoginInfo } from "@bindings/beanfun"
import { TitleBar } from "@/components/layout/TitleBar"
import { TasksDialog } from "@/components/reminders/TasksDialog"
import { UpcomingDialog } from "@/components/reminders/UpcomingDialog"
import { cn } from "@/lib/utils"
import { HomePage } from "@/pages/HomePage"
import { LoginPage } from "@/pages/LoginPage"
import { LoginsErrorPage } from "@/pages/LoginsErrorPage"
import { SettingsPage } from "@/pages/SettingsPage"
import { useGameStateEventBridge } from "@/queries/gameState"
import { useLoginsChangedBridge, useLoginsQuery } from "@/queries/logins"
import { useMapleStatusEventBridge } from "@/queries/mapleStatus"
import { resetQRQueries, useQRStateEventBridge } from "@/queries/qrLogin"
import { useRemindersChangedBridge } from "@/queries/reminders"
import { useSessionEndedBridge } from "@/queries/session"
import { addingLoginAtom } from "@/state/auth"
import { settingsOpenAtom, settingsVisitAtom } from "@/state/settings"

function routeFor(logins: UseQueryResult<LoginInfo[]>, adding: boolean, closeAdding: () => void, retryLogins: () => void) {
  if (logins.data === undefined) {
    if (logins.errorUpdateCount === 0) return null
    return <LoginsErrorPage error={logins.error} isRetrying={logins.isFetching} onRetry={retryLogins} />
  }
  if (logins.data.length === 0) return <LoginPage />
  if (adding) return <LoginPage onBack={closeAdding} />
  return <HomePage />
}

const SCROLL_KEYS = new Set([" ", "PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End"])

function scrollFromKeyboardWhenNothingIsFocused(scroller: HTMLDivElement) {
  function focusScroller(event: KeyboardEvent) {
    if (!SCROLL_KEYS.has(event.key)) return
    if (document.activeElement === document.body) scroller.focus({ preventScroll: true })
  }
  window.addEventListener("keydown", focusScroller)
  return () => window.removeEventListener("keydown", focusScroller)
}

function App() {
  // Single subscriber for the backend's game:state-changed push event;
  // funnels payloads into the gameStateQueryKey React Query cache so
  // HomePage's smart button derives label/action reactively. Lives
  // here (not inside HomePage) so the subscription survives logout →
  // login navigation without a re-mount churn.
  useGameStateEventBridge()
  useMapleStatusEventBridge()
  useQRStateEventBridge()
  useSessionEndedBridge()
  useLoginsChangedBridge()
  useRemindersChangedBridge()

  const logins = useLoginsQuery()
  const [adding, setAdding] = useAtom(addingLoginAtom)
  const settingsOpen = useAtomValue(settingsOpenAtom)
  const settingsVisit = useAtomValue(settingsVisitAtom)
  const qc = useQueryClient()

  async function closeAdding() {
    try {
      await LoginService.CancelQRLogin()
    } catch (err) {
      console.error("login: CancelQRLogin failed", err)
    }
    setAdding(false)
    resetQRQueries(qc)
  }

  function retryLogins() {
    void logins.refetch()
  }

  return (
    <div className="flex h-dvh flex-col">
      <div
        ref={scrollFromKeyboardWhenNothingIsFocused}
        tabIndex={-1}
        className={cn("relative min-h-0 flex-1 overflow-y-auto outline-hidden", settingsOpen && "scroll-pt-14")}
      >
        <div className="page-stack">
          <div className="page" hidden={settingsOpen} inert={settingsOpen}>
            {routeFor(logins, adding, closeAdding, retryLogins)}
          </div>
          {settingsVisit > 0 && (
            <div className="page" hidden={!settingsOpen} inert={!settingsOpen}>
              <SettingsPage key={settingsVisit} />
            </div>
          )}
        </div>
      </div>
      <UpcomingDialog />
      <TasksDialog />
      <TitleBar className="order-first" />
    </div>
  )
}

export default App
