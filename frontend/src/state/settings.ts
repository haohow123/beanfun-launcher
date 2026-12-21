import { atom } from "jotai"

const settingsOpenStateAtom = atom(false)

export const settingsVisitAtom = atom(0)

export const settingsOpenerAtom = atom<HTMLElement | null>(null)

export const settingsOpenAtom = atom(
  (get) => get(settingsOpenStateAtom),
  (get, set, open: boolean) => {
    if (open && !get(settingsOpenStateAtom)) {
      set(settingsVisitAtom, (visits) => visits + 1)
      set(settingsOpenerAtom, document.activeElement instanceof HTMLElement ? document.activeElement : null)
    }
    set(settingsOpenStateAtom, open)
  },
)

/** dismissedBackupPathAtom holds the backup path whose notice the user closed, so the banner stays hidden across pages. */
export const dismissedBackupPathAtom = atom("")
