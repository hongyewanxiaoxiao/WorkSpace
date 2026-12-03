param([Parameter(Mandatory)][int]$ProcessNumber)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class WorkbenchDisplay {
    public delegate bool Visitor(IntPtr h, IntPtr param);
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left,Top,Right,Bottom; }
    [DllImport("user32.dll")] static extern bool EnumWindows(Visitor visit,IntPtr param);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out int pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window,StringBuilder name,int length);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr window,out Rect rect);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr GetWindowDpiAwarenessContext(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern bool AreDpiAwarenessContextsEqual(IntPtr a,IntPtr b);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window,uint flags);
    [DllImport("shcore.dll")] static extern int GetScaleFactorForMonitor(IntPtr monitor,out int scale);
    public static int Scale(IntPtr window){int scale;GetScaleFactorForMonitor(MonitorFromWindow(window,2),out scale);return scale;}
    public static IntPtr Find(int pid){
        IntPtr main=IntPtr.Zero;
        EnumWindows(delegate(IntPtr h, IntPtr ignored){int owner;GetWindowThreadProcessId(h,out owner);
            if(owner!=pid)return true;var name=new StringBuilder(256);GetClassName(h,name,256);
            Rect rect;GetClientRect(h,out rect);
            if(rect.Right-rect.Left>400 && (name.ToString().StartsWith("WindowsForms10.Window") || name.ToString()=="Chrome_WidgetWin_1")){main=h;return false;}return true;
        },IntPtr.Zero);return main;
    }
}
'@
$prior=[WorkbenchDisplay]::SetThreadDpiAwarenessContext([IntPtr](-4))
try {
    $window=[WorkbenchDisplay]::Find($ProcessNumber)
    if ($window -eq [IntPtr]::Zero) {throw 'Test window not found'}
    $rect=New-Object 'WorkbenchDisplay+Rect'
    $null=[WorkbenchDisplay]::GetClientRect($window,[ref]$rect)
    $context=[WorkbenchDisplay]::GetWindowDpiAwarenessContext($window)
    $awareness='unknown'
    foreach($pair in @(@(-1,'unaware'),@(-2,'system'),@(-3,'per-monitor'),@(-4,'per-monitor-v2'),@(-5,'unaware-gdi'))){
        if([WorkbenchDisplay]::AreDpiAwarenessContextsEqual($context,[IntPtr]($pair[0]))){$awareness=$pair[1];break}
    }
    [pscustomobject]@{awareness=$awareness;dpi=[WorkbenchDisplay]::GetDpiForWindow($window);monitorPercent=[WorkbenchDisplay]::Scale($window);
        perMonitorV2=[WorkbenchDisplay]::AreDpiAwarenessContextsEqual($context,[IntPtr](-4));width=$rect.Right-$rect.Left;height=$rect.Bottom-$rect.Top} | ConvertTo-Json -Compress
} finally {$null=[WorkbenchDisplay]::SetThreadDpiAwarenessContext($prior)}
