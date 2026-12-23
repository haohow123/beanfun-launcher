param([string]$Title, [string]$Picture)
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Native {
  public const string Program = "launcher-apptest";
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string type, string title);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int process);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr canvas, uint flags);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static IntPtr FindVisible(string title) {
    IntPtr window = IntPtr.Zero;
    while ((window = FindWindowEx(IntPtr.Zero, window, null, title)) != IntPtr.Zero) {
      int process;
      GetWindowThreadProcessId(window, out process);
      if (IsWindowVisible(window) && System.Diagnostics.Process.GetProcessById(process).ProcessName == Program) return window;
    }
    return IntPtr.Zero;
  }
}
"@
[void][Native]::SetProcessDPIAware()
[Console]::Out.WriteLine('ready')
$limit = [DateTime]::Now.AddSeconds(30)
do { $window = [Native]::FindVisible($Title) } until ($window -ne 0 -or [DateTime]::Now -gt $limit)
$rect = New-Object Native+Rect
[void][Native]::GetWindowRect($window, [ref]$rect)
$size = New-Object Drawing.Size ($rect.Right - $rect.Left), ($rect.Bottom - $rect.Top)
if ($size.Width -le 0) { [Console]::Out.WriteLine('no window'); exit 1 }
$frame = New-Object Drawing.Bitmap $size.Width, $size.Height
$canvas = [Drawing.Graphics]::FromImage($frame)
$renderFullContent = 2
$clock = [Diagnostics.Stopwatch]::StartNew()
$last = ''
while ($clock.Elapsed.TotalSeconds -lt 8) {
  $handle = $canvas.GetHdc()
  [void][Native]::PrintWindow($window, $handle, $renderFullContent)
  $canvas.ReleaseHdc($handle)
  $color = $frame.GetPixel(12, $size.Height - 12)
  $now = '{0},{1},{2}' -f $color.R, $color.G, $color.B
  if ($now -ne $last) { [Console]::Out.WriteLine("$($clock.ElapsedMilliseconds) $now"); $last = $now }
}
$frame.Save($Picture)
[Console]::Out.WriteLine('done')
