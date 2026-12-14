import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { Service as SettingsService } from "@bindings/settings"

export const settingsStatusQueryKey = ["settings", "status"] as const

/** useSettingsStatusQuery reports whether the settings file is unreadable or was found corrupt. */
export function useSettingsStatusQuery() {
  return useQuery({
    queryKey: settingsStatusQueryKey,
    queryFn: () => SettingsService.Status(),
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
}

export type Appearance = "light" | "dark" | ""

export const appearanceQueryKey = ["settings", "appearance"] as const

/** useAppearanceQuery reads the saved light/dark choice; "" follows the system. */
export function useAppearanceQuery() {
  return useQuery({
    queryKey: appearanceQueryKey,
    queryFn: async () => toAppearance(await SettingsService.Appearance()),
  })
}

function toAppearance(v: string | undefined): Appearance {
  return v === "light" || v === "dark" ? v : ""
}

const colorSchemeMeta = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')

function applyAppearance(a: Appearance) {
  colorSchemeMeta()?.setAttribute("content", a || "light dark")
}

/** useSetAppearanceMutation switches the page's theme at once and saves it, switching back if the save fails. */
export function useSetAppearanceMutation(opts?: { onError?: (err: unknown) => void }) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (a: Appearance) => SettingsService.SetAppearance(a),
    onMutate: (a) => {
      const previous = toAppearance(colorSchemeMeta()?.content)
      applyAppearance(a)
      qc.setQueryData(appearanceQueryKey, a)
      return { previous }
    },
    onError: (err, _a, ctx) => {
      if (ctx) {
        applyAppearance(ctx.previous)
        qc.setQueryData(appearanceQueryKey, ctx.previous)
      }
      opts?.onError?.(err)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: settingsStatusQueryKey }),
  })
}
