import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, powerMonitor, protocol, Tray } from 'electron';
import fs from 'fs';
import path from 'path';
import { DatabaseManager } from './db/database';
import { registerIpcHandlers } from './ipc/handlers';
import { createMaintenance } from '../core/lib/maintenance';

import { registerMedia } from './wallpaper';

app.commandLine.appendSwitch('enable-gpu-rasterization');
protocol.registerSchemesAsPrivileged([{scheme:'workbench-media',privileges:{standard:true,secure:true,stream:true,corsEnabled:true,supportFetchAPI:true}}]);
const brandIcon = path.join(__dirname, '../../build/icon.png');
const alternateData = process.argv.find(arg => arg.startsWith('--data-dir='))?.slice(11) || process.env.WORKBENCH_USER_DATA_DIR;
let pendingAutoStart = process.argv.includes('--autostart');

async function configureStartup(enabled: boolean) {
  if (!app.isPackaged || alternateData || process.platform !== 'win32') return;
  const options = {name:'MyWorkbench',path:process.execPath,args:['--autostart']};
  const current = app.getLoginItemSettings(options);
  if (current.openAtLogin !== enabled) app.setLoginItemSettings({...options,openAtLogin:enabled});
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let closeAction: 'hide' | 'quit' | null = null;
let closeRequest = 0;
let closeTimer: ReturnType<typeof setTimeout> | undefined;
let canQuit = false;
let closeToTray = false;

let db: DatabaseManager;

function showWindow() {
  pendingAutoStart = false;
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  // Windows can consume the first ShowWindow call with STARTF_USESHOWWINDOW/SW_HIDE on a login launch.
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}

function finishClose() {
  if (closeAction === 'hide') {
    closeAction = null;
    mainWindow?.hide();
    return;
  }
  canQuit = true;
  app.quit();
}

function requestClose(action: 'hide' | 'quit') {
  if (closeAction) {
    if (action === 'quit') closeAction = action;
    return;
  }
  closeAction = action;
  if (!mainWindow || mainWindow.webContents.isCrashed()) {
    finishClose();
    return;
  }
  mainWindow.webContents.send('workbench:before-close', ++closeRequest);
  closeTimer = setTimeout(() => {
    closeAction = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      showWindow();
      void dialog.showMessageBox(mainWindow, {
        type: 'warning',
        message: '工作台尚未确认笔记保存。请检查编辑器中的保存状态，再关闭窗口。',
      });
    }
  }, 5000);
}

function syncTheme() {
  const [appearance] = db.query("SELECT theme FROM app_settings WHERE id='settings'");
  const theme = appearance?.theme;
  nativeTheme.themeSource = theme === 'dark' || theme === 'light' || theme === 'system' ? theme : 'system';
}

async function createWindow() {
  syncTheme();
  const dark = nativeTheme.shouldUseDarkColors;
  mainWindow = new BrowserWindow({
    width: 1260,
    height: 840,
    minWidth: 980,
    minHeight: 640,
    title: '我的工作台',
    icon: brandIcon,
    backgroundColor: dark ? '#111f2b' : '#e3edf1',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    show: false,
  });
  Menu.setApplicationMenu(null);
  mainWindow.once('ready-to-show', () => {
    const [settings] = db.query('SELECT launch_at_startup,startup_silent_to_tray FROM app_settings WHERE id=?',['settings']);
    if (!(pendingAutoStart && tray && settings?.launch_at_startup && settings?.startup_silent_to_tray)) showWindow();
    pendingAutoStart = false;
  });
  mainWindow.on('minimize', () => {
    if (tray) mainWindow?.hide();
  });
  mainWindow.on('close', (event) => {
    if (canQuit) return;
    event.preventDefault();
    requestClose(tray && closeToTray ? 'hide' : 'quit');
  });
  mainWindow.on('closed', () => {
    clearTimeout(closeTimer);
    closeAction = null;
    mainWindow = null;
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow?.webContents.getURL()) event.preventDefault();
  });
  if (app.isPackaged) {
    mainWindow.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},
      (_details,callback)=>callback({cancel:true}));
  }
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl && !app.isPackaged) {
    await mainWindow.loadURL(devUrl);
  } else {
    await mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }
}

function createTray(): Tray {
  const instance = new Tray(path.join(__dirname,'../../build/icon.ico'));
  instance.setToolTip('我的工作台');
  instance.setContextMenu(Menu.buildFromTemplate([
    { label: '打开工作台', click: showWindow },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() },
  ]));
  instance.on('double-click', showWindow);
  instance.on('balloon-click', showWindow);
  return instance;
}

function syncTray() {
  const [settings] = db.query("SELECT minimize_to_tray, close_to_tray FROM app_settings WHERE id = 'settings';");
  closeToTray = Boolean(settings?.close_to_tray);
  if (settings?.minimize_to_tray) {
    tray ??= createTray();
  } else if (tray) {
    tray.destroy();
    tray = null;
    if (mainWindow && !mainWindow.isVisible()) showWindow();
  }
}

let legacyDataDirectory: string | undefined;
let dataPathError: string | undefined;
try {
  const installDirectory = path.dirname(process.execPath);
  const installed = app.isPackaged && process.platform === 'win32' &&
    fs.existsSync(path.join(installDirectory, '.workbench-installed'));
  const target = alternateData || (installed ? path.join(installDirectory, 'data') : undefined);
  if (target) {
    if (!path.isAbsolute(target)) throw new Error('WORKBENCH_USER_DATA_DIR must be an absolute path');
    if (installed && !alternateData) legacyDataDirectory = app.getPath('userData');
    fs.mkdirSync(target, { recursive: true });
    app.setPath('userData', target);
    app.setPath('sessionData', target);
  }
} catch (error) {
  dataPathError = error instanceof Error ? error.message : String(error);
}

if (dataPathError !== undefined) {
  dialog.showErrorBox('无法打开工作台数据目录', `请确认安装目录可由当前 Windows 用户写入。\n\n${dataPathError}`);
  app.exit(1);
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.on('before-quit', (event) => {
    if (canQuit || !mainWindow) return;
    event.preventDefault();
    requestClose('quit');
  });
  app.on('window-all-closed', () => app.quit());

  ipcMain.on('workbench:close-ready', (event, token: number, saved: boolean) => {
    if (!closeAction || token !== closeRequest || event.sender !== mainWindow?.webContents) return;
    clearTimeout(closeTimer);
    if (saved === true) {
      finishClose();
    } else {
      closeAction = null;
      showWindow();
    }
  });

  app.whenReady().then(async () => {
    db = DatabaseManager.getInstance();
    // WebView2 opens this same file with FileShare.None. Chromium's instance lock covers other Electron windows.
    if (process.platform === 'win32') {
      const directory = db.getDataDir();
      fs.mkdirSync(directory, { recursive: true });
      try {
        const lease = fs.openSync(path.join(directory, '.workbench-session'), 'a+');
        app.once('quit', () => fs.closeSync(lease));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EBUSY')
          throw new Error('另一个工作台正在使用此数据目录。请先退出该窗口，再切换版本。');
        throw error;
      }
    }
    await db.init(legacyDataDirectory);
    await registerMedia(db.getDataDir());
    const sendMaintenance = (error?: string) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('workbench:maintenance', error);
    };
    const runMaintenance = createMaintenance(db, (title, content) => {
      if (!tray) return false;
      tray.displayBalloon({ title, content, iconType: 'info', respectQuietTime: true });
      return true;
    }, error => {
      if (error) console.error(error);
      sendMaintenance(error);
    });
    let startupSyncing: Promise<void> | null = null;
    let startupSyncPending = false;
    const syncStartup = () => {
      startupSyncPending = true;
      if (startupSyncing) return startupSyncing;
      startupSyncing = (async () => {
        while (startupSyncPending) {
          startupSyncPending = false;
          const [settings] = db.query("SELECT launch_at_startup FROM app_settings WHERE id='settings'");
          await configureStartup(Boolean(settings?.launch_at_startup));
        }
      })().finally(() => { startupSyncing = null; });
      return startupSyncing;
    };
    await syncStartup();
    registerIpcHandlers(db, change => {
      if (change === 'theme') {
        syncTheme();
        return;
      }
      if (change === 'settings') {
        syncTheme();
        syncTray();
        void syncStartup().catch(error => sendMaintenance(String(error)));
      }
      void runMaintenance();
    }, configureStartup);
    syncTray();
    await createWindow();
    runMaintenance();
    const timer = setInterval(runMaintenance, 30_000);
    app.once('will-quit', () => {
      clearTimeout(closeTimer);
      clearInterval(timer);
    });
    powerMonitor.on('resume', () => runMaintenance(true));
  }).catch(error => {
    dialog.showErrorBox('无法打开工作台', `请检查工作台数据目录和备份。\n\n${error instanceof Error ? error.message : String(error)}`);
    canQuit = true;
    app.exit(1);
  });
}
