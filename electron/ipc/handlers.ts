import { BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron';
import { registerHandlers } from '../../core/handlers';
import { DatabaseManager } from '../db/database';

export function registerIpcHandlers(db: DatabaseManager, onSettingsChange: () => void): void {
  registerHandlers(db, (channel, handler) => {
    ipcMain.handle(channel, (_event, ...args) => handler(...args));
  }, {
    chooseExport: async defaultPath => {
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: '导出数据库完整备份',
        defaultPath,
        filters: [
          { name: 'SQLite 数据库备份 (*.db)', extensions: ['db'] },
          { name: '所有文件 (*.*)', extensions: ['*'] },
        ],
      });
      return !canceled && filePath ? { token: filePath, path: filePath } : null;
    },
    chooseImport: async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog({
        title: '选择要恢复的数据库备份文件',
        filters: [
          { name: 'SQLite 数据库文件 (*.db;*.sqlite)', extensions: ['db', 'sqlite'] },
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
  }, onSettingsChange);
}
