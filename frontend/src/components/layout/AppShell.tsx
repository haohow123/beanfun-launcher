import { type ReactNode } from "react"

import { SettingsStatusBanner } from "@/components/layout/SettingsStatusBanner"
import { cn } from "@/lib/utils"

export function AppShell({ children, mainClassName = "items-center justify-center p-6" }: { children: ReactNode; mainClassName?: string }) {
  return (
    <div className="flex flex-1 flex-col bg-background">
      <SettingsStatusBanner />
      <main className={cn("flex flex-1", mainClassName)}>{children}</main>
    </div>
  )
}
