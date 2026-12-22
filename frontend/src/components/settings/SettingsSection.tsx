import { useAtom, useAtomValue } from "jotai"
import { ChevronRight, TriangleAlert } from "lucide-react"
import { type ReactNode } from "react"

import { type SectionValue } from "@/lib/sectionValue"
import { openSectionsAtom, type SettingsSectionId, settingsTargetAtom } from "@/state/settings"

interface SettingsSectionProps {
  id: SettingsSectionId
  title: string
  value: SectionValue
  onOpen?: () => void
  children: ReactNode
}

export function sectionHeadingId(id: SettingsSectionId): string {
  return `settings-${id}-heading`
}

function showOnMount(summary: HTMLElement | null) {
  summary?.scrollIntoView({ block: "start" })
  summary?.focus({ preventScroll: true })
}

export function SettingsSection({ id, title, value, onOpen, children }: SettingsSectionProps) {
  const [openSections, setOpenSections] = useAtom(openSectionsAtom)
  const target = useAtomValue(settingsTargetAtom)

  function handleToggle(details: HTMLDetailsElement) {
    const isOpen = details.open
    setOpenSections((sections) => ({ ...sections, [id]: isOpen }))
    if (isOpen) onOpen?.()
  }

  return (
    <details
      id={`settings-${id}`}
      open={openSections[id] ?? false}
      onToggle={(event) => handleToggle(event.currentTarget)}
      className="settings-section group/section border-b"
    >
      <summary
        ref={target === id ? showOnMount : undefined}
        className="flex cursor-pointer scroll-mt-16 list-none items-center gap-2 px-4 py-3.5 outline-highlight -outline-offset-2 group-open/section:bg-hover hover:bg-hover focus-visible:outline-2"
      >
        <ChevronRight className="size-4 shrink-0 text-dim group-open/section:rotate-90 motion-safe:transition-transform" />
        <h2 id={sectionHeadingId(id)} className="shrink-0 text-sm font-semibold">
          {title}
        </h2>
        <span className="ml-auto flex min-w-0 items-center gap-1 text-xs text-muted-foreground group-open/section:hidden">
          {value.isWarning && <TriangleAlert className="size-3.5 shrink-0 text-warning" />}
          <span className={value.isWarning ? "truncate text-warning" : "truncate"}>{value.text}</span>
        </span>
      </summary>
      <div className="flex flex-col gap-3 px-4 pt-3 pb-4">{children}</div>
    </details>
  )
}
