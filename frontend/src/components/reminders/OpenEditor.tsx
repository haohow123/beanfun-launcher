import { Button } from "@/components/ui/button"
import { friendlyError } from "@/lib/errors"
import { type useOpenRemindersEditorMutation } from "@/queries/reminders"

type OpenEditor = ReturnType<typeof useOpenRemindersEditorMutation>

export function OpenEditorButton({ editor }: { editor: OpenEditor }) {
  return (
    <Button variant="outline" size="sm" onClick={() => editor.mutate()}>
      開啟 reminders 網頁
    </Button>
  )
}

export function OpenEditorLink({ editor }: { editor: OpenEditor }) {
  return (
    <Button variant="link" size="xs" className="-my-1 h-6 rounded-sm px-0 text-inherit underline" onClick={() => editor.mutate()}>
      開啟網頁修正
    </Button>
  )
}

export function OpenReleasesLink({ releases }: { releases: OpenEditor }) {
  return (
    <Button variant="link" size="xs" className="-my-1 h-6 rounded-sm px-0 text-inherit underline" onClick={() => releases.mutate()}>
      開啟下載頁
    </Button>
  )
}

export function OpenEditorError({ editor }: { editor: OpenEditor }) {
  if (!editor.isError) return null
  return (
    <p role="alert" className="text-xs text-destructive">
      網頁沒有打開：{friendlyError(editor.error)}
    </p>
  )
}
