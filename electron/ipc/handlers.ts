import { chooseWallpaper, copyWallpaperDraft, discardWallpaper } from '../wallpaper';
import { BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron';
import { registerHandlers, type DesktopChange } from '../../core/handlers';
import { DatabaseManager } from '../db/database';

export function registerIpcHandlers(db: DatabaseManager, onDesktopChange: (change: DesktopChange) => void, configureStartup: (enabled: boolean) => Promise<void>): void {
  registerHandlers(db, (channel, handler) => {
    ipcMain.handle(channel, (_event, ...args) => handler(...args));
  }, {
    chooseWallpaper: preview => chooseWallpaper(db.getDataDir(), preview),
    copyWallpaperDraft: name => copyWallpaperDraft(db.getDataDir(), name),
    discardWallpaper: name => discardWallpaper(db.getDataDir(), name),
    configureStartup,
    chooseExport: async defaultPath => {
      const bundle = defaultPath.endsWith('.workbench.zip');
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: bundle ? '导出完整备份' : '导出数据库',
        defaultPath,
        filters: bundle ? [{name:'工作台完整备份',extensions:['workbench.zip']}] : [
          { name: 'SQLite 数据库备份 (*.db)', extensions: ['db'] },
          { name: '所有文件 (*.*)', extensions: ['*'] },
        ],
      });
      return !canceled && filePath ? { token: filePath, path: filePath } : null;
    },
    chooseImport: async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog({
        title: '选择要恢复的工作台备份',
        filters: [
          { name: '工作台备份', extensions: ['zip','db','sqlite'] },
          { name: '所有文件 (*.*)', extensions: ['*'] },
        ],
        properties: ['openFile'],
      });
      if (canceled || filePaths.length === 0) return null;
      const options = {
        type: 'warning' as const,
        title: '恢复工作台备份',
        message: '要用选中的备份恢复工作台吗？',
        detail: '恢复前会把当前数据另存为备份。',
        buttons: ['取消', '恢复备份'],
        defaultId: 0,
        cancelId: 0,
      };
      const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
      const confirmation = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
      return confirmation.response === 1 ? { token: filePaths[0], path: filePaths[0] } : null;
    },
    openDataDirectory: async () => {
      const error = await shell.openPath(db.getDataDir());
      if (error) throw new Error(error);
    },
    notify: async (title, body) => {
      if (!Notification.isSupported()) return false;
      new Notification({ title, body }).show();
      return true;
    },
    openExternal: url => shell.openExternal(url),
  }, onDesktopChange);
}
