import { Channel, type CheckResult, type Tasks, TaskOwner } from "@bindings/reminders"

export const REMOVE_TASKS_COMMAND =
  "$s = New-Object -ComObject Schedule.Service; $s.Connect(); $f = $s.GetFolder('\\windows-discord-reminders'); @($f.GetTasks(1)) | ForEach-Object { $f.DeleteTask($_.Name, 0) }; $s.GetFolder('\\').DeleteFolder('windows-discord-reminders', 0)"

export function timesText(times: string[]): string {
  return times.length > 0 ? `（${times.join("、")}）` : ""
}

function replacingText(tasks: Tasks): string[] {
  if (tasks.owner === TaskOwner.TasksLauncher) return [`先移除現有的 ${tasks.count} 個排程，再照目前的設定檔建立。`]
  if (tasks.owner === TaskOwner.TasksOther) {
    return [`會取代從別的地方裝的 ${tasks.count} 個提醒排程${timesText(tasks.times)}。只移除排程，不會刪那個資料夾裡的檔案。`]
  }
  return []
}

export function installPoints(tasks: Tasks, check: CheckResult): string[] {
  const { times, channel } = check
  const target = channel === Channel.ChannelDiscord ? "發到 Discord" : "跳 Windows 通知"
  return [
    `在工作排程器的 \\windows-discord-reminders\\ 建立 ${times.length} 個排程${timesText(times)}，用一般使用者權限執行，不需要系統管理員。`,
    ...replacingText(tasks),
    `關掉 launcher 也會照常${target}；launcher 本身不再另外發。`,
    "刪掉 launcher 不會移除排程，要先回來關掉「發送提醒」，或把發送方式改回「launcher 開著時」。",
  ]
}

export function removePoints(tasks: Tasks, keepsSending: boolean): string[] {
  return [
    `刪除工作排程器裡的 ${tasks.count} 個提醒排程和排程用的設定快照。`,
    keepsSending ? "之後改回 launcher 開著時才發。" : "之後不會再發提醒。",
    "你的設定檔不受影響，之後可以再改用 Windows 排程。",
  ]
}

export function takeOverPoints(tasks: Tasks): string[] {
  return [
    `電腦上有 ${tasks.count} 個從別的地方裝的提醒排程${timesText(tasks.times)}，所以 launcher 先不發，避免重複。`,
    `確定後會移除這 ${tasks.count} 個排程，只移除排程，不會刪那個資料夾裡的檔案。`,
    "之後由 launcher 發送，內容以 launcher 選的設定檔為準；要關著 launcher 也發，發送方式選「Windows 排程」。",
  ]
}
