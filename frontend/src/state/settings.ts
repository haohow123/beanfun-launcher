import { atom } from "jotai"

export type SettingsSectionId = "appearance" | "game-path" | "reminders" | "alert-sound"

const settingsOpenStateAtom = atom(false)

export const settingsVisitAtom = atom(0)

export const settingsOpenerAtom = atom<HTMLElement | null>(null)

export const openSectionsAtom = atom<Partial<Record<SettingsSectionId, boolean>>>({})

export const settingsTargetAtom = atom<SettingsSectionId | undefined>(undefined)

export const settingsOpenAtom = atom(
  (get) => get(settingsOpenStateAtom),
  (get, set, open: boolean) => {
    if (open && !get(settingsOpenStateAtom)) {
      set(settingsTargetAtom, undefined)
      set(settingsVisitAtom, (visits) => visits + 1)
      set(settingsOpenerAtom, document.activeElement instanceof HTMLElement ? document.activeElement : null)
    }
    set(settingsOpenStateAtom, open)
  },
)

export const openSettingsSectionAtom = atom(null, (get, set, section: SettingsSectionId) => {
  set(openSectionsAtom, (sections) => ({ ...sections, [section]: true }))
  if (get(settingsOpenStateAtom)) return
  set(settingsOpenAtom, true)
  set(settingsTargetAtom, section)
})

/** dismissedBackupPathAtom holds the backup path whose notice the user closed, so the banner stays hidden across pages. */
export const dismissedBackupPathAtom = atom("")
