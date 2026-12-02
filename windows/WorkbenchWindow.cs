using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Timer = System.Windows.Forms.Timer;

namespace Workbench
{
    internal sealed class WorkbenchWindow : Form
    {
        private const string ResourceHost = "workbench.invalid";
        private const string AppPage = "https://" + ResourceHost + "/index.html";
        private readonly WebView2 browser;
        private readonly NotifyIcon tray;
        private readonly ContextMenuStrip trayMenu;
        private readonly Timer maintenanceTimer = new Timer { Interval = 30000 };
        private readonly Timer closeTimer = new Timer { Interval = 5000 };
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 16384, RecursionLimit = 8 };
        private readonly StorageBridge storage;
        private readonly string installation;
        private readonly string profile;
        private readonly int testPort;
        private RegisteredWaitHandle activationWatch;
        private bool rendererReady;
        private bool allowExit;
        private bool trayEnabled;
        private bool closeToTray;
        private bool dialogOpen;
        private bool closeWillExit;
        private string closeToken;

        internal WorkbenchWindow(string installation, string profile, int testPort, StorageBridge storage)
        {
            this.installation = installation;
            this.profile = profile;
            this.testPort = testPort;
            this.storage = storage;

            Text = "我的工作台";
            Size = new Size(1260, 840);
            MinimumSize = new Size(980, 640);
            StartPosition = FormStartPosition.CenterScreen;

            browser = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(241, 245, 249) };
            Controls.Add(browser);
            trayMenu = new ContextMenuStrip();
            trayMenu.Items.Add("打开工作台", null, delegate { ShowWorkbench(); });
            trayMenu.Items.Add(new ToolStripSeparator());
            trayMenu.Items.Add("退出", null, delegate { RequestClose(true); });
            tray = new NotifyIcon { Text = Text, Icon = SystemIcons.Application, ContextMenuStrip = trayMenu };
            tray.DoubleClick += delegate { ShowWorkbench(); };
            tray.BalloonTipClicked += delegate { ShowWorkbench(); };
            tray.BalloonTipClosed += delegate { if (!trayEnabled) tray.Visible = false; };

            maintenanceTimer.Tick += delegate { SendMaintenance(false); };
            closeTimer.Tick += delegate { CloseTimedOut(); };
        }

        protected override async void OnShown(EventArgs e)
        {
            base.OnShown(e);
            try
            {
                var assets = Path.Combine(installation, "resources");
                if (!File.Exists(Path.Combine(assets, "index.html")))
                    throw new IOException("工作台资源不完整，请重新安装。");
                CoreWebView2Environment.GetAvailableBrowserVersionString();
                var options = new CoreWebView2EnvironmentOptions(testPort == 0 ? null :
                    "--remote-debugging-port=" + testPort + " --remote-debugging-address=127.0.0.1");
                var environment = await CoreWebView2Environment.CreateAsync(null, profile, options);
                if (IsDisposed) return;
                await browser.EnsureCoreWebView2Async(environment);
                if (IsDisposed) return;
                ConfigureBrowser(environment);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                StartupFailed("请安装 Microsoft Edge WebView2 Evergreen Runtime 后重新打开工作台。");
            }
            catch (Exception error)
            {
                StartupFailed(error.Message);
            }
        }

        private void ConfigureBrowser(CoreWebView2Environment environment)
        {
            var web = browser.CoreWebView2;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.Settings.AreDevToolsEnabled = testPort != 0;
            web.Settings.IsGeneralAutofillEnabled = false;
            web.Settings.IsPasswordAutosaveEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.Settings.IsZoomControlEnabled = false;
            web.Settings.AreHostObjectsAllowed = true;
            web.Settings.IsWebMessageEnabled = true;
            web.SetVirtualHostNameToFolderMapping(ResourceHost, Path.Combine(installation, "resources"),
                CoreWebView2HostResourceAccessKind.DenyCors);
            web.NavigationStarting += delegate(object _, CoreWebView2NavigationStartingEventArgs args)
            {
                args.Cancel = !IsAppPage(args.Uri);
            };
            web.FrameNavigationStarting += delegate(object _, CoreWebView2NavigationStartingEventArgs args)
            {
                args.Cancel = true;
            };
            web.NewWindowRequested += delegate(object _, CoreWebView2NewWindowRequestedEventArgs args)
            {
                args.Handled = true;
            };
            web.PermissionRequested += delegate(object _, CoreWebView2PermissionRequestedEventArgs args)
            {
                args.State = CoreWebView2PermissionState.Deny;
            };
            web.DownloadStarting += delegate(object _, CoreWebView2DownloadStartingEventArgs args)
            {
                args.Cancel = true;
            };
            web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            web.WebResourceRequested += delegate(object _, CoreWebView2WebResourceRequestedEventArgs args)
            {
                Uri uri;
                if (!Uri.TryCreate(args.Request.Uri, UriKind.Absolute, out uri) ||
                    uri.Scheme != Uri.UriSchemeHttps || uri.Host != ResourceHost || !uri.IsDefaultPort)
                    args.Response = environment.CreateWebResourceResponse(null, 403, "Forbidden", "");
            };
            web.WebMessageReceived += ReceiveMessage;
            web.NavigationCompleted += delegate(object _, CoreWebView2NavigationCompletedEventArgs args)
            {
                if (!args.IsSuccess && args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    BeginInvoke((Action)(() => StartupFailed("无法加载工作台资源。请重新安装。")));
            };
            web.ProcessFailed += delegate(object _, CoreWebView2ProcessFailedEventArgs args)
            {
                if (args.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    args.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                    BeginInvoke((Action)(() => StartupFailed("工作台页面意外关闭，请重新启动。")));
            };
            web.AddHostObjectToScript("workbenchStorage", storage);
            web.Navigate(AppPage);
        }

        private static bool IsAppPage(string uri)
        {
            return String.Equals(uri, AppPage, StringComparison.Ordinal);
        }

        private void ReceiveMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!IsAppPage(e.Source)) return;
            var message = e.WebMessageAsJson;
            if (message.Length > json.MaxJsonLength) return;
            Dictionary<string, object> request;
            try { request = json.Deserialize<Dictionary<string, object>>(message); }
            catch (ArgumentException) { return; }
            catch (InvalidOperationException) { return; }
            object id, op, args;
            if (request == null || !request.TryGetValue("id", out id) || !(id is int) || (int)id <= 0 ||
                !request.TryGetValue("operation", out op) || !(op is string) ||
                !request.TryGetValue("args", out args) || !(args is System.Collections.IList)) return;
            var keys = (System.Collections.IList)args;
            var values = new object[keys.Count];
            keys.CopyTo(values, 0);
            // A modal Windows dialog must run after the WebView2 callback returns.
            BeginInvoke((Action)(() => HandleRequest((int)id, (string)op, values)));
        }

        private void HandleRequest(int id, string operation, object[] args)
        {
            if (IsDisposed || allowExit || !IsAppPage(browser.CoreWebView2.Source)) return;
            try
            {
                var value = Dispatch(operation, args);
                Send(new { id = id, success = true, value = value });
            }
            catch (Exception error)
            {
                Send(new { id = id, success = false, error = error.Message });
            }
        }

        private object Dispatch(string operation, object[] args)
        {
            switch (operation)
            {
                case "app:ready":
                    rendererReady = true;
                    maintenanceTimer.Start();
                    SendMaintenance(false);
                    return null;
                case "app:failed":
                    StartupFailed(TextArgument(args, 0, 5000));
                    return null;
                case "close:ready":
                    if (closeToken != null && closeToken == TextArgument(args, 0, 32))
                    {
                        closeTimer.Stop();
                        closeToken = null;
                        if (BooleanArgument(args, 1)) FinishClose();
                        else ShowWorkbench();
                    }
                    return null;
                case "tray:configure":
                    trayEnabled = BooleanArgument(args, 0);
                    closeToTray = BooleanArgument(args, 1);
                    tray.Visible = trayEnabled;
                    if (!trayEnabled && !Visible) ShowWorkbench();
                    return null;
                case "system:notify":
                    tray.Visible = true;
                    tray.ShowBalloonTip(6000, TextArgument(args, 0, 63),
                        TextArgument(args, 1, 255), ToolTipIcon.Info);
                    return true;
                case "system:openDataDirectory":
                    Process.Start(new ProcessStartInfo(storage.DataDirectory) { UseShellExecute = true });
                    return null;
                case "system:openExternal":
                    Uri site;
                    if (!Uri.TryCreate(TextArgument(args, 0, 8192), UriKind.Absolute, out site) ||
                        (site.Scheme != Uri.UriSchemeHttp && site.Scheme != Uri.UriSchemeHttps))
                        throw new ArgumentException("仅支持 HTTP 或 HTTPS 网址。");
                    Process.Start(new ProcessStartInfo(site.AbsoluteUri) { UseShellExecute = true });
                    return null;
                case "backup:chooseExport":
                    return ChooseBackup(true, TextArgument(args, 0, 64));
                case "backup:chooseImport":
                    return ChooseBackup(false, null);
                default:
                    throw new InvalidOperationException("此工作台操作不可用。");
            }
        }

        private static string TextArgument(object[] args, int index, int limit)
        {
            var text = index < args.Length ? args[index] as string : null;
            if (text == null || text.Length > limit) throw new ArgumentException("无效的工作台操作参数。");
            return text;
        }

        private static bool BooleanArgument(object[] args, int index)
        {
            if (index >= args.Length || !(args[index] is bool)) throw new ArgumentException("无效的工作台操作参数。");
            return (bool)args[index];
        }

        private object ChooseBackup(bool export, string defaultFile)
        {
            if (dialogOpen) throw new InvalidOperationException("请先完成当前备份操作。");
            dialogOpen = true;
            try
            {
                if (export)
                {
                    using (var dialog = new SaveFileDialog
                    {
                        Title = "导出数据库完整备份",
                        FileName = Path.GetFileName(defaultFile),
                        Filter = "SQLite 数据库备份 (*.db)|*.db|所有文件 (*.*)|*.*",
                        DefaultExt = "db",
                        AddExtension = true,
                        RestoreDirectory = true,
                    })
                    {
                        return dialog.ShowDialog(this) == DialogResult.OK
                            ? storage.AuthorizeSelection(dialog.FileName, true) : null;
                    }
                }
                using (var dialog = new OpenFileDialog
                {
                    Title = "选择要恢复的数据库备份文件",
                    Filter = "SQLite 数据库文件 (*.db;*.sqlite)|*.db;*.sqlite|所有文件 (*.*)|*.*",
                    RestoreDirectory = true,
                })
                {
                    if (dialog.ShowDialog(this) != DialogResult.OK) return null;
                    var confirmation = MessageBox.Show(this, "要用选中的备份恢复工作台吗？\n恢复前会把当前数据另存为备份。",
                        "恢复工作台备份", MessageBoxButtons.OKCancel, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
                    return confirmation == DialogResult.OK ? storage.AuthorizeSelection(dialog.FileName, false) : null;
                }
            }
            finally { dialogOpen = false; }
        }

        internal void WatchActivation(EventWaitHandle activation)
        {
            if (activationWatch != null) return;
            activationWatch = ThreadPool.RegisterWaitForSingleObject(activation, delegate
            {
                try { BeginInvoke((Action)ShowWorkbench); }
                catch (InvalidOperationException) { }
            }, null, Timeout.Infinite, false);
        }

        private void ShowWorkbench()
        {
            if (IsDisposed || allowExit) return;
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (trayEnabled && WindowState == FormWindowState.Minimized) Hide();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            base.OnFormClosing(e);
            if (allowExit || e.CloseReason == CloseReason.WindowsShutDown || e.CloseReason == CloseReason.TaskManagerClosing)
                return;
            e.Cancel = true;
            RequestClose(!trayEnabled || !closeToTray);
        }

        private void RequestClose(bool exit)
        {
            if (closeToken != null)
            {
                closeWillExit |= exit;
                return;
            }
            if (dialogOpen) return;
            closeWillExit = exit;
            if (!rendererReady)
            {
                if (exit) BeginInvoke((Action)FinishClose);
                else Hide();
                return;
            }
            closeToken = Guid.NewGuid().ToString("N");
            closeTimer.Start();
            Send(new { eventName = "beforeClose", token = closeToken });
        }

        private void FinishClose()
        {
            if (!closeWillExit)
            {
                Hide();
                return;
            }
            allowExit = true;
            Close();
        }

        private void CloseTimedOut()
        {
            closeTimer.Stop();
            closeToken = null;
            ShowWorkbench();
            MessageBox.Show(this, "工作台尚未确认笔记保存。请检查编辑器中的保存状态，再关闭窗口。",
                "我的工作台", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }

        protected override void WndProc(ref Message m)
        {
            const int powerBroadcast = 0x0218;
            const int resumeAutomatic = 0x0012;
            if (m.Msg == powerBroadcast && m.WParam.ToInt32() == resumeAutomatic) SendMaintenance(true);
            base.WndProc(ref m);
        }

        private void SendMaintenance(bool resumed)
        {
            if (rendererReady && !allowExit && !dialogOpen)
                Send(new { eventName = "maintenance", resumed = resumed });
        }

        private void Send(object message)
        {
            if (!IsDisposed && !allowExit && browser.CoreWebView2 != null && IsAppPage(browser.CoreWebView2.Source))
                browser.CoreWebView2.PostWebMessageAsJson(json.Serialize(message));
        }

        private void StartupFailed(string description)
        {
            if (IsDisposed || allowExit) return;
            maintenanceTimer.Stop();
            Environment.ExitCode = 1;
            ShowWorkbench();
            allowExit = true;
            MessageBox.Show(this, description, "无法打开工作台", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                if (activationWatch != null) activationWatch.Unregister(null);
                maintenanceTimer.Dispose();
                closeTimer.Dispose();
                tray.Dispose();
                trayMenu.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
