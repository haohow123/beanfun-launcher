import { AppShell } from "@/components/layout/AppShell"
import { Hero } from "@/components/layout/Hero"
import { LoadError } from "@/components/LoadError"

export function LoginsErrorPage({ error, isRetrying, onRetry }: { error: unknown; isRetrying: boolean; onRetry: () => void }) {
  return (
    <AppShell mainClassName="flex-col">
      <Hero />
      <section className="px-4 pt-2">
        <LoadError subject="登入狀態" error={error} isRetrying={isRetrying} onRetry={onRetry} />
      </section>
    </AppShell>
  )
}
