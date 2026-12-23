param([int]$ProcessId, [int]$Seconds)
Add-Type @"
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDeviceEnumerator { int EnumAudioEndpoints(int flow, int state, out IntPtr devices); int GetDefaultAudioEndpoint(int flow, int role, out IDevice device); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDevice { int Activate(ref Guid id, int context, IntPtr options, [MarshalAs(UnmanagedType.IUnknown)] out object result); }
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessionManager { int A(); int B(); int GetSessionEnumerator(out ISessions sessions); }
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISessions { int GetCount(out int count); int GetSession(int index, out ISession session); }
[Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISession { int A(); int B(); int C(); int D(); int E(); int F(); int G(); int H(); int I(); int J(); int K(); int GetProcessId(out int id); }
[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMeter { int GetPeakValue(out float peak); }
public static class Audio {
  public static float Peak(int processId) {
    IDevice device;
    ((IDeviceEnumerator)new DeviceEnumerator()).GetDefaultAudioEndpoint(0, 0, out device);
    if (device == null) throw new Exception("no audio output device");
    var id = typeof(ISessionManager).GUID;
    object manager;
    device.Activate(ref id, 23, IntPtr.Zero, out manager);
    ISessions sessions;
    ((ISessionManager)manager).GetSessionEnumerator(out sessions);
    int count;
    sessions.GetCount(out count);
    float loudest = 0;
    for (var i = 0; i < count; i++) {
      ISession session;
      sessions.GetSession(i, out session);
      int owner;
      session.GetProcessId(out owner);
      if (owner != processId) continue;
      float peak;
      ((IMeter)session).GetPeakValue(out peak);
      loudest = Math.Max(loudest, peak);
    }
    return loudest;
  }
}
"@
[Console]::Out.WriteLine('ready')
$clock = [Diagnostics.Stopwatch]::StartNew()
$loudest = 0
while ($clock.Elapsed.TotalSeconds -lt $Seconds -and $loudest -lt 0.001) {
  $loudest = [Audio]::Peak($ProcessId)
  Start-Sleep -Milliseconds 20
}
[Console]::Out.WriteLine('peak ' + $loudest.ToString([Globalization.CultureInfo]::InvariantCulture))
