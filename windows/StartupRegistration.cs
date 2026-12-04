using System;
using Microsoft.Win32;

namespace Workbench
{
    internal static class StartupRegistration
    {
        internal static void Configure(string executable, bool enabled)
        {
            using (var run = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"))
            {
                if (run == null) throw new InvalidOperationException("无法访问当前用户的开机启动注册表项。");
                const string name = "MyWorkbench";
                string command = "\"" + executable + "\" --autostart";
                string current = run.GetValue(name) as string;
                if (enabled && !String.Equals(current, command, StringComparison.OrdinalIgnoreCase))
                    run.SetValue(name, command, RegistryValueKind.String);
                else if (!enabled && String.Equals(current, command, StringComparison.OrdinalIgnoreCase))
                    run.DeleteValue(name, false);
            }
        }
    }
}
