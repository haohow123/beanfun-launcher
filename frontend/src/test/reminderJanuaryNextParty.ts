import january from "@/test/reminderJanuaryDays.json" with { type: "json" }

export const NEXT_PARTY = {
  "2026-12-31 10:00": { date: "2027-01-15", note: "", lastDay: "2027-01-17", until: "20:30" },
  "2027-01-02 10:00": { date: "2027-01-29", note: "", lastDay: "2027-01-31", until: "20:30" },
} as const

export type NextPartyDay = keyof typeof NEXT_PARTY

export function januaryWithNextParty(at: NextPartyDay) {
  const source = january[at]
  return {
    ...source,
    events: source.events.map((event) => (event.name === "派對樂園" ? { ...event, dates: [...event.dates, NEXT_PARTY[at]] } : event)),
  }
}
