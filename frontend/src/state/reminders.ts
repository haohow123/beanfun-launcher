import { atom } from "jotai"

export const upcomingVisitAtom = atom(0)

export interface DiscordDraft {
  webhook?: string
  role?: string
}

export const discordDraftAtom = atom<DiscordDraft>({})
