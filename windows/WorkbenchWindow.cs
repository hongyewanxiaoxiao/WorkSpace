using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Timer = System.Windows.Forms.Timer;

namespace Workbench
{
    internal sealed class WorkbenchWindow : Form
    {
        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr window, int command);
        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr window);
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

        private const string ResourceHost = "workbench.invalid";
        private const string AppPage = "https://" + ResourceHost + "/index.html";
        private const int ImmersiveDarkMode = 20;
        private const int ImmersiveDarkModeLegacy = 19;
        private const int CaptionColor = 35;
        private const int CaptionTextColor = 36;
        private const int DefaultDwmColor = -1;
        private readonly WebView2 browser;
        private readonly Icon appIcon;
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
        private readonly bool isolated;
        private bool pendingAutoStart;
        private bool silentOnLogin;
        private bool revealing;
        private bool rendererReady;
        private bool? lastVisibility;
        private bool allowExit;
        private bool trayEnabled;
        private bool closeToTray;
        private bool dialogOpen;
        private bool closeWillExit;
        private string closeToken;
        private int titleBarBackground = DefaultDwmColor;
        private int titleBarText = DefaultDwmColor;
        private bool darkTitleBar;

        internal WorkbenchWindow(string installation, string profile, int testPort, StorageBridge storage, bool isolated, bool autoStart)
        {
            this.installation = installation;
            this.profile = profile;
            this.testPort = testPort;
            this.storage = storage;

            this.isolated = isolated;
            pendingAutoStart = autoStart;
            Opacity = 0;
            if (autoStart) ShowInTaskbar = false;
            appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Icon = appIcon;
            Text = "我的工作台";
            Size = new Size(1260, 840);
            MinimumSize = new Size(980, 640);
            StartPosition = FormStartPosition.CenterScreen;

            browser = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(227, 237, 241) };
            Controls.Add(browser);
            trayMenu = new ContextMenuStrip();
            trayMenu.Items.Add("打开工作台", null, delegate { ShowWorkbench(); });
            trayMenu.Items.Add(new ToolStripSeparator());
            trayMenu.Items.Add("退出", null, delegate { RequestClose(true); });
            tray = new NotifyIcon { Text = Text, Icon = appIcon, ContextMenuStrip = trayMenu };
            tray.DoubleClick += delegate { ShowWorkbench(); };
            tray.BalloonTipClicked += delegate { if (!trayEnabled) tray.Visible = false; ShowWorkbench(); };
            tray.BalloonTipClosed += delegate { if (!trayEnabled) tray.Visible = false; };

            maintenanceTimer.Tick += delegate { SendMaintenance(false); };
            closeTimer.Tick += delegate { CloseTimedOut(); };
        }

        private Size ScaledWindow(int width, int height, int dpi)
        {
            var work = Screen.FromControl(this).WorkingArea;
            return new Size(Math.Min(work.Width, (int)Math.Round(width * dpi / 96.0)),
                Math.Min(work.Height, (int)Math.Round(height * dpi / 96.0)));
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            MinimumSize = ScaledWindow(980, 640, DeviceDpi);
            Size = ScaledWindow(1260, 840, DeviceDpi);
            CenterToScreen();
        }

        protected override void OnDpiChanged(DpiChangedEventArgs e)
        {
            MinimumSize = ScaledWindow(980, 640, e.DeviceDpiNew);
            base.OnDpiChanged(e);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            if (titleBarBackground != DefaultDwmColor) ApplyTitleBarColors();
        }

        protected override void OnSystemColorsChanged(EventArgs e)
        {
            base.OnSystemColorsChanged(e);
            if (IsHandleCreated && titleBarBackground != DefaultDwmColor) ApplyTitleBarColors();
        }

        private void ApplyTitleBarColors()
        {
            var highContrast = SystemInformation.HighContrast;
            var dark = !highContrast && darkTitleBar ? 1 : 0;
            var background = highContrast ? DefaultDwmColor : titleBarBackground;
            var text = highContrast ? DefaultDwmColor : titleBarText;
            browser.DefaultBackgroundColor = dark != 0 ? Color.FromArgb(17, 31, 43) : Color.FromArgb(227, 237, 241);
            if (!IsHandleCreated) return;
            try
            {
                if (DwmSetWindowAttribute(Handle, ImmersiveDarkMode, ref dark, sizeof(int)) != 0)
                    DwmSetWindowAttribute(Handle, ImmersiveDarkModeLegacy, ref dark, sizeof(int));
                // Older Windows builds ignore custom caption colors and keep their native frame.
                DwmSetWindowAttribute(Handle, CaptionColor, ref background, sizeof(int));
                DwmSetWindowAttribute(Handle, CaptionTextColor, ref text, sizeof(int));
            }
            catch (DllNotFoundException) { }
            catch (EntryPointNotFoundException) { }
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
                // Keep glass composition, WebGL and video on the GPU. Raster workers avoid blocking
                // the GPU process on a cold Skia tile when the appearance panel opens.
                var arguments = "--disable-gpu-rasterization";
                if (testPort != 0) arguments += " --remote-debugging-port=" + testPort + " --remote-debugging-address=127.0.0.1";
                var options = new CoreWebView2EnvironmentOptions(arguments);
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
            WallpaperFiles.ClearDrafts(storage.DataDirectory);
            web.SetVirtualHostNameToFolderMapping(WallpaperFiles.Host, WallpaperFiles.DirectoryPath(storage.DataDirectory),
                CoreWebView2HostResourceAccessKind.Allow);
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
                    uri.Scheme != Uri.UriSchemeHttps || !uri.IsDefaultPort || (uri.Host != ResourceHost &&
                    !(uri.Host == WallpaperFiles.Host && WallpaperFiles.IsReadable(storage.DataDirectory, uri.AbsolutePath.Substring(1)))))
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
            return uri == AppPage || (uri != null && uri.StartsWith(AppPage + "#", StringComparison.Ordinal));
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
            if (IsDisposed || allowExit || browser.CoreWebView2 == null || !IsAppPage(browser.CoreWebView2.Source)) return;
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
                    if (!rendererReady)
                    {
                        bool silent = pendingAutoStart && trayEnabled && silentOnLogin;
                        pendingAutoStart = false;
                        if (silent) { Hide(); Opacity = 1; }
                        else ShowWorkbench();
                    }
                    rendererReady = true;
                    lastVisibility = null;
                    maintenanceTimer.Start();
                    SendMaintenance(false);
                    SendVisibility();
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
                    silentOnLogin = BooleanArgument(args, 2);
                    if (rendererReady && !trayEnabled && !Visible) ShowWorkbench();
                    return null;
                case "startup:configure":
                    if (!isolated) StartupRegistration.Configure(Application.ExecutablePath, BooleanArgument(args, 0));
                    return null;
                case "wallpaper:choose":
                    return ChooseWallpaper(args.Length > 0 && BooleanArgument(args, 0));
                case "wallpaper:copyDraft":
                    return WallpaperFiles.CopyDraft(storage.DataDirectory, TextArgument(args, 0, 64));
                case "wallpaper:discard":
                    WallpaperFiles.Discard(storage.DataDirectory, TextArgument(args, 0, 64));
                    return null;
                case "window:setTitleBarColors":
                    var background = ColorArgument(args, 0);
                    var text = ColorArgument(args, 1);
                    var dark = BooleanArgument(args, 2);
                    titleBarBackground = background;
                    titleBarText = text;
                    darkTitleBar = dark;
                    ApplyTitleBarColors();
                    return null;
                case "system:notify":
                    var tipTitle = TextArgument(args, 0, 63);
                    var tipBody = TextArgument(args, 1, 255);
                    if (String.IsNullOrWhiteSpace(tipBody)) return false;
                    tray.Visible = true;
                    tray.ShowBalloonTip(6000, tipTitle, tipBody, ToolTipIcon.Info);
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

        private static int ColorArgument(object[] args, int index)
        {
            if (index >= args.Length || !(args[index] is int) || (int)args[index] < 0 || (int)args[index] > 0xffffff)
                throw new ArgumentException("无效的标题栏颜色。");
            var color = Color.FromArgb(unchecked((int)0xff000000) | (int)args[index]);
            return ColorTranslator.ToWin32(color);
        }

        private object ChooseWallpaper(bool preview)
        {
            if (dialogOpen) throw new InvalidOperationException("请先完成当前选择。");
            dialogOpen = true;
            try
            {
                using (var picker = new OpenFileDialog {
                    Title = "选择本地壁纸", RestoreDirectory = true,
                    Filter = "图片与视频|*.jpg;*.jpeg;*.png;*.webp;*.avif;*.gif;*.mp4;*.webm"
                })
                {
                    return picker.ShowDialog(this) == DialogResult.OK
                        ? WallpaperFiles.Import(storage.DataDirectory, picker.FileName, preview) : null;
                }
            }
            finally { dialogOpen = false; }
        }

        private object ChooseBackup(bool export, string defaultFile)
        {
            if (dialogOpen) throw new InvalidOperationException("请先完成当前备份操作。");
            dialogOpen = true;
            try
            {
                if (export)
                {
                    var bundle = defaultFile.EndsWith(".workbench.zip",StringComparison.OrdinalIgnoreCase);
                    using (var dialog = new SaveFileDialog
                    {
                        Title = bundle ? "导出完整备份" : "导出数据库",
                        FileName = Path.GetFileName(defaultFile),
                        Filter = bundle ? "工作台完整备份|*.workbench.zip" : "SQLite 数据库备份|*.db",
                        DefaultExt = bundle ? "workbench.zip" : "db",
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
                    Title = "选择要恢复的工作台备份",
                    Filter = "工作台备份|*.workbench.zip;*.db;*.sqlite|所有文件|*.*",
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
                if (IsDisposed) return;
                try { BeginInvoke((Action)ShowWorkbench); }
                catch (InvalidOperationException) { }
            }, null, Timeout.Infinite, false);
        }

        private void ShowWorkbench()
        {
            if (IsDisposed || allowExit) return;
            pendingAutoStart = false;
            revealing = true;
            try
            {
                // Recreate the taskbar handle while hidden, before making the window opaque.
                if (!ShowInTaskbar) { Hide(); ShowInTaskbar = true; }
                bool restore = WindowState == FormWindowState.Minimized || IsIconic(Handle);
                Opacity = 1;
                Show();
                const int swShow = 5, swRestore = 9;
                ShowWindow(Handle, restore || IsIconic(Handle) ? swRestore : swShow);
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                Activate();
            }
            finally { revealing = false; SendVisibility(); }
        }

        private void SendVisibility()
        {
            if (!rendererReady) return;
            bool visible = Visible && WindowState != FormWindowState.Minimized;
            if (lastVisibility == visible) return;
            lastVisibility = visible;
            Send(new { eventName = "visibility", visible });
        }

        protected override void OnVisibleChanged(EventArgs e)
        {
            base.OnVisibleChanged(e);
            SendVisibility();
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (!revealing && trayEnabled && WindowState == FormWindowState.Minimized) Hide();
            SendVisibility();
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
            if (IsDisposed || allowExit) return;
            ShowWorkbench();
            MessageBox.Show(this, "工作台尚未确认笔记保存。请检查编辑器中的保存状态，再关闭窗口。",
                "我的工作台", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }

        protected override void WndProc(ref Message m)
        {
            const int powerBroadcast = 0x0218;
            const int resumeAutomatic = 0x0012;
            if (m.Msg == powerBroadcast && m.WParam == (IntPtr)resumeAutomatic) SendMaintenance(true);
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
            closeTimer.Stop();
            closeToken = null;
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
                tray.Visible = false;
                tray.Icon = null;
                tray.Dispose();
                trayMenu.Dispose();
                Icon = null;
                if (appIcon != null) appIcon.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
