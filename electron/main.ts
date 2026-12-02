import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, powerMonitor, Tray } from 'electron';
import fs from 'fs';
import path from 'path';
import { DatabaseManager } from './db/database';
import { registerIpcHandlers } from './ipc/handlers';
import { collectNewReminders } from '../core/lib/reminders';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let closeAction: 'hide' | 'quit' | null = null;
let closeTimer: ReturnType<typeof setTimeout> | undefined;
let canQuit = false;
let closeToTray = false;
let lastMaintenanceError = '';

let db: DatabaseManager;

function showWindow() {
  if (mainWindow?.isMinimized()) mainWindow.restore();
  mainWindow?.show();
  mainWindow?.focus();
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
  mainWindow.webContents.send('workbench:before-close');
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

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1260,
    height: 840,
    minWidth: 980,
    minHeight: 640,
    title: '我的工作台',
    backgroundColor: '#f1f5f9',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    show: false,
  });
  Menu.setApplicationMenu(null);
  mainWindow.once('ready-to-show', showWindow);
  mainWindow.on('minimize', () => {
    if (tray) mainWindow?.hide();
  });
  mainWindow.on('close', (event) => {
    if (canQuit) return;
    event.preventDefault();
    requestClose(tray && closeToTray ? 'hide' : 'quit');
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl && !app.isPackaged) {
    await mainWindow.loadURL(devUrl);
  } else {
    await mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }
}

function createTray(): Tray {
  const size = 16;
  const icon = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if ((x - 8) ** 2 + (y - 8) ** 2 > 49) continue;
      icon.writeUInt32LE(0xff1373c6, (y * size + x) * 4);
    }
  }
  const instance = new Tray(nativeImage.createFromBuffer(icon, { width: size, height: size }));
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

function runMaintenance(wokeUp = false) {
  let backupChanged = false;
  const errors: string[] = [];
  try {
    backupChanged = db.checkDailyAutoBackup();
  } catch (error) {
    errors.push(`自动备份未完成：${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    if (tray) {
      const messages = collectNewReminders(db);
      if (messages.length > 0) {
        const content = messages.slice(0, 3).join('\n') +
          (messages.length > 3 ? `\n另有 ${messages.length - 3} 项，打开工作台查看。` : '');
        tray.displayBalloon({ title: '家人与纪念日', content, iconType: 'info', respectQuietTime: true });
      }
    }
  } catch (error) {
    errors.push(`纪念日提醒未完成：${error instanceof Error ? error.message : String(error)}`);
  }

  const message = errors.join('\n');
  if (message && message !== lastMaintenanceError) console.error(message);
  if (wokeUp || backupChanged || message !== lastMaintenanceError) {
    mainWindow?.webContents.send('workbench:maintenance', message === lastMaintenanceError ? '' : message);
  }
  lastMaintenanceError = message;
}

let legacyDataDirectory: string | undefined;
let dataPathError: string | undefined;
try {
  const alternateData = process.env.WORKBENCH_USER_DATA_DIR;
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

  ipcMain.on('workbench:close-ready', (event, saved: boolean) => {
    if (!closeAction || event.sender !== mainWindow?.webContents) return;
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
    await db.init(legacyDataDirectory);
    registerIpcHandlers(db, () => {
      syncTray();
      runMaintenance();
    });
    syncTray();
    await createWindow();
    runMaintenance();
    const timer = setInterval(runMaintenance, 30_000);
    app.once('will-quit', () => clearInterval(timer));
    powerMonitor.on('resume', () => runMaintenance(true));
  }).catch(error => {
    dialog.showErrorBox('无法打开工作台', `请检查工作台数据目录和备份。\n\n${error instanceof Error ? error.message : String(error)}`);
    canQuit = true;
    app.quit();
  });
}
