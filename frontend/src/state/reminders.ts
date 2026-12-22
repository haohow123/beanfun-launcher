import { atom } from "jotai"

export const upcomingVisitAtom = atom(0)

export const manageVisitAtom = atom(0)

export type TasksDialogKind = "install" | "remove" | "admin"

export const tasksDialogAtom = atom<{ kind: TasksDialogKind; visit: number }>({ kind: "install", visit: 0 })
