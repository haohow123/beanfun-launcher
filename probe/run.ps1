$ErrorActionPreference = 'Continue'
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class U {
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
 [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder b, int n);
 public static string Top() { var b = new StringBuilder(200); GetWindowText(GetForegroundWindow(), b, 200); return b.ToString(); }
 public static void Go(IntPtr h) { keybd_event(0x12,0,0,UIntPtr.Zero); keybd_event(0x12,0,2,UIntPtr.Zero); SetForegroundWindow(h); }
}
'@
function Say($t) { $line = "PS " + (Get-Date).ToUniversalTime().ToString('HH:mm:ss.fff') + " $t"; Write-Host $line }
$log = "$env:RUNNER_TEMP\app.log"
$app = Start-Process .\probe.exe -RedirectStandardError $log -RedirectStandardOutput "$env:RUNNER_TEMP\out.log" -PassThru
foreach ($state in 'Maximized','Normal') {
  $code = "Add-Type -AssemblyName System.Windows.Forms; `$f = New-Object Windows.Forms.Form; `$f.Text='cover$state'; `$f.WindowState='$state'; `$f.Width=200; `$f.Height=150; `$f.StartPosition='Manual'; [Windows.Forms.Application]::Run(`$f)"
  Set-Content "$env:RUNNER_TEMP\$state.ps1" $code
}
$covers = @{}
foreach ($state in 'Maximized','Normal') { $covers[$state] = Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',"$env:RUNNER_TEMP\$state.ps1" -PassThru }
Start-Sleep 15
$h = @{}
Get-Process | Where-Object MainWindowTitle | ForEach-Object { Say "window $($_.Id) $($_.ProcessName) '$($_.MainWindowTitle)'" }
$app.Refresh(); $main = $app.MainWindowHandle
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class F { [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t); }
'@
foreach ($state in 'Maximized','Normal') { $covers[$state].Refresh(); $h[$state] = $covers[$state].MainWindowHandle }
if ($h['Maximized'] -eq 0 -or $h['Normal'] -eq 0) { throw 'cover windows not found' }
if ($main -eq 0) { $main = [F]::FindWindow($null,'Beanfun Launcher') }
Say "handles main=$main max=$($h.Maximized) normal=$($h.Normal)"
[U]::Go($main); Start-Sleep 11; Say "start top='$([U]::Top())'"
foreach ($case in @(@('Maximized',10.5,$false),@('Normal',10.5,$false),@('Maximized',0.8,$false),@('Normal',10.5,$true),@('Maximized',10.5,$true))) {
  Say "=== away cover=$($case[0]) secs=$($case[1]) cmd=$($case[2])"
  [U]::Go($h[$case[0]]); Start-Sleep -Milliseconds 300; Say "top='$([U]::Top())'"
  if ($case[2]) { cmd /c "powershell -NoProfile -Command exit" | Out-Null }
  Start-Sleep -Milliseconds ([int]($case[1]*1000)-300)
  Say 'BACK'; [U]::Go($main); Start-Sleep -Milliseconds 500; Say "top='$([U]::Top())'"
  Start-Sleep 5
}
Stop-Process -Id $app.Id, $covers.Maximized.Id, $covers.Normal.Id -Force
Write-Host '---- app log'; Get-Content $log | Where-Object { $_ -match 'PROBE|ERROR|WARN' }
