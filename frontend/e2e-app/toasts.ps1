param([string]$AppId)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$history = [Windows.UI.Notifications.ToastNotificationManager]::History
foreach ($toast in $history.GetHistory($AppId)) {
  [Console]::Out.WriteLine((@($toast.Content.GetElementsByTagName('text') | ForEach-Object { $_.InnerText }) -join ' | '))
}
$history.Clear($AppId)
