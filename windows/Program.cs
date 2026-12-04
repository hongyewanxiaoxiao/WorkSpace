using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("我的工作台")]
[assembly: System.Reflection.AssemblyProduct("我的工作台")]
[assembly: System.Runtime.InteropServices.ComVisible(false)]

namespace Workbench
{
    internal static class Program
    {
        private const string DataOverride = "WORKBENCH_USER_DATA_DIR";
        private const string LegacyOverride = "WORKBENCH_LEGACY_USER_DATA_DIR";

        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                Run(args);
            }
            catch (Exception error)
            {
                Environment.ExitCode = 1;
                MessageBox.Show("请检查工作台数据目录和备份。\n\n" + error.Message,
                    "无法打开工作台", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private static void Run(string[] args)
        {
            var installation = AppDomain.CurrentDomain.BaseDirectory;
            var cliData = Option(args, "--data-dir=");
            var selectedData = !String.IsNullOrEmpty(cliData) ? cliData : Environment.GetEnvironmentVariable(DataOverride);
            var isolated = !String.IsNullOrEmpty(selectedData);
            var dataDirectory = isolated ? AbsolutePath(selectedData) : Path.Combine(installation, "data");
            var legacyDirectory = isolated ? Environment.GetEnvironmentVariable(LegacyOverride) :
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "my-workbench");
            if (!String.IsNullOrEmpty(legacyDirectory)) legacyDirectory = AbsolutePath(legacyDirectory);
            else legacyDirectory = null;
            if (legacyDirectory != null && String.Equals(legacyDirectory, AbsolutePath(dataDirectory), StringComparison.OrdinalIgnoreCase))
                legacyDirectory = null;

            int testPort = 0;
            var testPortOption = Option(args, "--test-port=");
            if (testPortOption != null &&
                (!isolated || !Int32.TryParse(testPortOption, out testPort) || testPort < 1024 || testPort > 65535))
                throw new ArgumentException("桌面测试端口需要指定独立的数据目录和有效端口。");

            Directory.CreateDirectory(dataDirectory);
            var identity = HashDirectory(dataDirectory);
            var profile = isolated ? Path.Combine(dataDirectory, ".webview2-test") :
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "my-workbench", "WebView2", identity);

            var instanceName = @"Local\my-workbench-" + identity;
            using (var activate = new EventWaitHandle(false, EventResetMode.AutoReset, instanceName + "-activate"))
            using (var mutex = new Mutex(false, instanceName))
            {
                bool acquired;
                try { acquired = mutex.WaitOne(0); }
                catch (AbandonedMutexException) { acquired = true; }
                if (!acquired)
                {
                    activate.Set();
                    return;
                }

                try
                {
                    using (var databaseLease = OpenSession(dataDirectory))
                    using (var window = new WorkbenchWindow(installation, profile, testPort,
                        new StorageBridge(dataDirectory, legacyDirectory), isolated, Array.IndexOf(args, "--autostart") >= 0))
                    {
                        window.HandleCreated += delegate
                        {
                            window.WatchActivation(activate);
                        };
                        Application.Run(window);
                    }
                }
                finally { mutex.ReleaseMutex(); }
            }
        }

        private static FileStream OpenSession(string directory)
        {
            try
            {
                return new FileStream(Path.Combine(directory, ".workbench-session"), FileMode.OpenOrCreate,
                    FileAccess.ReadWrite, FileShare.None, 1, FileOptions.DeleteOnClose);
            }
            catch (IOException error)
            {
                if ((error.HResult & 65535) == 32)
                    throw new IOException("另一个工作台正在使用此数据目录。请先退出该窗口，再切换版本。", error);
                throw;
            }
        }

        private static string Option(string[] args, string prefix)
        {
            foreach (var arg in args)
            {
                if (arg.StartsWith(prefix, StringComparison.Ordinal))
                    return arg.Substring(prefix.Length);
            }
            return null;
        }

        private static string AbsolutePath(string path)
        {
            if (path.Length < 3 || !(path.StartsWith(@"\\", StringComparison.Ordinal) ||
                (Char.IsLetter(path[0]) && path[1] == ':' && (path[2] == '\\' || path[2] == '/'))))
                throw new ArgumentException("工作台数据目录必须使用绝对路径。");
            return Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                + Path.DirectorySeparatorChar;
        }

        private static string HashDirectory(string directory)
        {
            var normalized = Path.GetFullPath(directory).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                .ToUpperInvariant();
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(normalized))).Replace("-", "");
        }
    }
}
