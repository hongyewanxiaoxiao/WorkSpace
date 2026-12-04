import { chooseWallpaper, copyWallpaperDraft, discardWallpaper } from '../wallpaper';
import { BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron';
import { registerHandlers, type DesktopChange } from '../../core/handlers';
import { DatabaseManager } from '../db/database';

export function registerIpcHandlers(db: DatabaseManager, onDesktopChange: (change: DesktopChange) => void, configureStartup: (enabled: boolean) => Promise<void>): void {
  let dialogOpen = false;
  async function withDialog<T>(message: string, run: () => Promise<T>): Promise<T> {
    if (dialogOpen) throw new Error(message);
    dialogOpen = true;
    try { return await run(); }
    finally { dialogOpen = false; }
  }
  const activeWindow = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];

  registerHandlers(db, (channel, handler) => {
    ipcMain.handle(channel, (_event, ...args) => handler(...args));
  }, {
    chooseWallpaper: preview => withDialog('请先完成当前选择', () => chooseWallpaper(db.getDataDir(), preview)),
    copyWallpaperDraft: name => copyWallpaperDraft(db.getDataDir(), name),
    discardWallpaper: name => discardWallpaper(db.getDataDir(), name),
    configureStartup,
    chooseExport: defaultPath => withDialog('请先完成当前备份操作', async () => {
      const bundle = defaultPath.endsWith('.workbench.zip');
      const options: Electron.SaveDialogOptions = {
        title: bundle ? '导出完整备份' : '导出数据库',
        defaultPath,
        filters: bundle ? [{name:'工作台完整备份',extensions:['workbench.zip']}] : [
          { name: 'SQLite 数据库备份 (*.db)', extensions: ['db'] },
          { name: '所有文件 (*.*)', extensions: ['*'] },
        ],
      };
      const parent = activeWindow();
      const { canceled, filePath } = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
      return !canceled && filePath ? { token: filePath, path: filePath } : null;
    }),
    chooseImport: () => withDialog('请先完成当前备份操作', async () => {
      const openOptions: Electron.OpenDialogOptions = {
        title: '选择要恢复的工作台备份',
        filters: [
          { name: '工作台备份', extensions: ['zip','db','sqlite'] },
          { name: '所有文件 (*.*)', extensions: ['*'] },
        ],
        properties: ['openFile'],
      };
      const parent = activeWindow();
      const { canceled, filePaths } = parent ? await dialog.showOpenDialog(parent, openOptions) : await dialog.showOpenDialog(openOptions);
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
      const confirmParent = activeWindow();
      const confirmation = confirmParent ? await dialog.showMessageBox(confirmParent, options) : await dialog.showMessageBox(options);
      return confirmation.response === 1 ? { token: filePaths[0], path: filePaths[0] } : null;
    }),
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
