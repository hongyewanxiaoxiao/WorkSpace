param([Parameter(Mandatory)][int]$ProcessNumber, [ValidateSet('file','minimize','visible','close','flash','restoreConfirm','busyDialog')][string]$Action, [string]$Value)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class TestWindow {
 public delegate bool Visitor(IntPtr hwnd,IntPtr data);
 [DllImport("user32.dll")] public static extern bool EnumWindows(Visitor action,IntPtr data);
 [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hwnd,Visitor action,IntPtr data);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd,StringBuilder name,int max);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr hwnd,uint msg,IntPtr w,string text);
 [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd,uint msg,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hwnd,int mode);
 [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr hwnd,int id);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd,StringBuilder name,int max);
 public static string Title(IntPtr h){var s=new StringBuilder(256);GetWindowText(h,s,s.Capacity);return s.ToString();}
 public static string Class(IntPtr h){var s=new StringBuilder(256);GetClassName(h,s,s.Capacity);return s.ToString();}
 [DllImport("user32.dll")] public static extern bool GetLayeredWindowAttributes(IntPtr hwnd,out uint key,out byte alpha,out uint flags);
 public static int WatchSilent(string exe,string data){
  var info=new System.Diagnostics.ProcessStartInfo(exe,"--autostart --data-dir=\""+data+"\""){UseShellExecute=false};
  using(var process=System.Diagnostics.Process.Start(info)){
   int samples=0;IntPtr h=IntPtr.Zero;
   try {
    var clock=System.Diagnostics.Stopwatch.StartNew();
    while(clock.ElapsedMilliseconds<2300){
     h=Find(process.Id,false);
     if(h!=IntPtr.Zero){
      samples++;uint key,flags;byte alpha;
      if(IsWindowVisible(h) && (!GetLayeredWindowAttributes(h,out key,out alpha,out flags) || (flags&2)==0 || alpha!=0))
       throw new Exception("Silent startup exposed an opaque window");
     }
     System.Threading.Thread.Sleep(2);
    }
    if(samples==0)throw new Exception("No native startup window observed");
    return samples;
   } finally {
    if(h!=IntPtr.Zero)PostMessage(h,16,IntPtr.Zero,IntPtr.Zero);
    if(!process.WaitForExit(5000)){process.Kill();process.WaitForExit();}
   }
  }
 }
 public static IntPtr Find(int id,bool dialog){
  IntPtr found=IntPtr.Zero; EnumWindows(delegate(IntPtr h,IntPtr d){int owner;GetWindowThreadProcessId(h,out owner);
   if(owner==id && (dialog ? Class(h)=="#32770" && IsWindowVisible(h) : (Class(h).StartsWith("WindowsForms10.Window") || Class(h)=="Chrome_WidgetWin_1") && Title(h)=="我的工作台")){found=h;return false;}return true;},IntPtr.Zero);return found;
 }
 public static void FileName(IntPtr dlg,string path){
  IntPtr edit=IntPtr.Zero,combo=GetDlgItem(dlg,1148);
  EnumChildWindows(combo!=IntPtr.Zero?combo:dlg,delegate(IntPtr h,IntPtr d){if(Class(h)=="Edit" && IsWindowVisible(h)){edit=h;return false;}return true;},IntPtr.Zero);
  if(edit==IntPtr.Zero)throw new Exception("File-name control missing");
  SendMessage(edit,12,IntPtr.Zero,path);PostMessage(dlg,273,(IntPtr)1,GetDlgItem(dlg,1));
 }
}
"@
if ($Action -eq 'flash') {
    $dataDir=Get-Item -LiteralPath $Value -Force
    $release=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\release')).Path
    if ($dataDir.Name -ne 'profile' -or $dataDir.Parent.Name -notlike '.verify-glass-*' -or $dataDir.Parent.Parent.FullName -ne $release) { throw 'Use an isolated verification profile' }
    [TestWindow]::WatchSilent((Join-Path $release 'webview2-x64\我的工作台.exe'),$dataDir.FullName)
    return
}
$dialog = $Action -in @('file','restoreConfirm','busyDialog')
$limit = [DateTime]::UtcNow.AddSeconds(12)
do {
    $handle = [TestWindow]::Find($ProcessNumber,$dialog)
    if ($handle -ne [IntPtr]::Zero -and ($Action -ne 'restoreConfirm' -or [TestWindow]::Title($handle) -eq '恢复工作台备份')) { break }
    $handle=[IntPtr]::Zero
    Start-Sleep -Milliseconds 90
} while ([DateTime]::UtcNow -lt $limit)
if ($handle -eq [IntPtr]::Zero) { throw "Test window missing in process $ProcessNumber" }
switch ($Action) {
    'busyDialog' {
        Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
        $window=[System.Windows.Automation.AutomationElement]::FromHandle($handle)
        $parts=$window.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
        $body=($parts | ForEach-Object { $_.Current.Name }) -join ' '
        if(!$body.Contains('另一个工作台正在使用此数据目录')) { throw ('Unexpected startup dialog: ' + $body) }
        $button=$parts | Where-Object { $_.Current.Name -in @('确定','OK') -and $_.Current.NativeWindowHandle } | Select-Object -First 1
        if(!$button){ throw ('Missing confirmation button: ' + (($parts | ForEach-Object { $_.Current.ControlType.ProgrammaticName + '=' + $_.Current.Name }) -join ', ')) }
        [void][TestWindow]::PostMessage([IntPtr]$button.Current.NativeWindowHandle,0x00F5,[IntPtr]::Zero,[IntPtr]::Zero)
    }
    'restoreConfirm' { [void][TestWindow]::PostMessage($handle,273,[IntPtr]1,[TestWindow]::GetDlgItem($handle,1)) }
    'file' { [TestWindow]::FileName($handle,$Value) }
    'minimize' { [void][TestWindow]::ShowWindowAsync($handle,6) }
    'visible' { [TestWindow]::IsWindowVisible($handle) }
    'close' { [void][TestWindow]::PostMessage($handle,16,[IntPtr]::Zero,[IntPtr]::Zero) }
}
