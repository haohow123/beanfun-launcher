param([string]$Exe, [string]$Title, [string]$Picture)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class Hidden {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Startup {
    public int Size; public string Reserved, Desktop, Title;
    public int X, Y, Width, Height, CharsX, CharsY, Fill, Flags; public short Show, Reserved2; public IntPtr Reserved3, In, Out, Err;
  }
  [StructLayout(LayoutKind.Sequential)] struct Started { public IntPtr Process, Thread; public int ProcessId, ThreadId; }
  public struct Rect { public int Left, Top, Right, Bottom; }
  delegate bool OnWindow(IntPtr window, IntPtr extra);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
  [DllImport("user32.dll")] static extern bool EnumDesktopWindows(IntPtr desktop, OnWindow found, IntPtr extra);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string app, string line, IntPtr a, IntPtr b, bool inherit, int flags, IntPtr env, string dir, ref Startup startup, out Started started);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int process);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr canvas, uint flags);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  static IntPtr desktop;
  public static int Start(string name, string exe) {
    const uint fullAccess = 0x10000000;
    desktop = CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, fullAccess, IntPtr.Zero);
    if (desktop == IntPtr.Zero) throw new Win32Exception();
    var startup = new Startup { Desktop = name };
    startup.Size = Marshal.SizeOf(startup);
    Started started;
    if (!CreateProcess(exe, null, IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref startup, out started)) throw new Win32Exception();
    return started.ProcessId;
  }
  public static IntPtr FindVisible(int process, string title) {
    var match = IntPtr.Zero;
    EnumDesktopWindows(desktop, (window, extra) => {
      int owner;
      GetWindowThreadProcessId(window, out owner);
      var text = new StringBuilder(256);
      GetWindowText(window, text, text.Capacity);
      if (owner != process || text.ToString() != title || !IsWindowVisible(window)) return true;
      match = window;
      return false;
    }, IntPtr.Zero);
    return match;
  }
}
"@
[void][Hidden]::SetProcessDPIAware()
$process = [Hidden]::Start('beanfun-launcher-apptest', $Exe)
[Console]::Out.WriteLine("started $process")
$limit = [DateTime]::Now.AddSeconds(30)
do { $window = [Hidden]::FindVisible($process, $Title) } until ($window -ne 0 -or [DateTime]::Now -gt $limit)
$rect = New-Object Hidden+Rect
[void][Hidden]::GetWindowRect($window, [ref]$rect)
$size = New-Object Drawing.Size ($rect.Right - $rect.Left), ($rect.Bottom - $rect.Top)
if ($size.Width -le 0) { [Console]::Out.WriteLine('no window'); exit 1 }
$frame = New-Object Drawing.Bitmap $size.Width, $size.Height
$canvas = [Drawing.Graphics]::FromImage($frame)
$renderFullContent = 2
$clock = [Diagnostics.Stopwatch]::StartNew()
$last = ''
while ($clock.Elapsed.TotalSeconds -lt 8) {
  $handle = $canvas.GetHdc()
  $isPainted = [Hidden]::PrintWindow($window, $handle, $renderFullContent)
  $canvas.ReleaseHdc($handle)
  $color = $frame.GetPixel(12, $size.Height - 12)
  $now = '{0},{1},{2}' -f $color.R, $color.G, $color.B
  if ($isPainted -and $now -ne $last) { [Console]::Out.WriteLine("$($clock.ElapsedMilliseconds) $now"); $last = $now }
}
$frame.Save($Picture)
[Console]::Out.WriteLine('done')
