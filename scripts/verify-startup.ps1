# Exercise the production registry writer with HKCU redirected into a disposable test key.
$ErrorActionPreference = 'Stop'
$source = Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\windows\StartupRegistration.cs') -Raw -Encoding utf8
$source += @"

namespace Workbench {
 public static class StartupTest {
  [System.Runtime.InteropServices.DllImport("advapi32.dll")] static extern int RegOverridePredefKey(System.IntPtr root,System.IntPtr target);
  public static void Verify(){
   var user=Microsoft.Win32.Registry.CurrentUser;
   string scratch="Software\\MyWorkbench-Verify-"+System.Guid.NewGuid().ToString("N");
   using(var hive=user.CreateSubKey(scratch)){
    System.IntPtr root=new System.IntPtr(unchecked((int)0x80000001));
    if(RegOverridePredefKey(root,hive.Handle.DangerousGetHandle())!=0)throw new System.Exception("Registry override failed");
    try {
     const string exe=@"D:\Test Folder\我的工作台.exe";
     StartupRegistration.Configure(exe,true);
     using(var run=user.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run")){
      if((string)run.GetValue("MyWorkbench")!="\""+exe+"\" --autostart")throw new System.Exception("Startup command mismatch");
     }
     StartupRegistration.Configure(exe,false);
     using(var run=user.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run")){
      if(run.GetValue("MyWorkbench")!=null)throw new System.Exception("Startup entry survived disabling");
     }
    } finally {RegOverridePredefKey(root,System.IntPtr.Zero);}
   }
   user.DeleteSubKeyTree(scratch);
  }
 }
}
"@
Add-Type -TypeDefinition $source
[Workbench.StartupTest]::Verify()
Write-Output 'Startup enable, quoted executable, --autostart and disable passed in redirected HKCU.'
