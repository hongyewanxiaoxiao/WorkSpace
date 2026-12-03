import { contextBridge, ipcRenderer } from 'electron';
import { createWorkbenchAPI } from '../core/api';

contextBridge.exposeInMainWorld('electronAPI', createWorkbenchAPI({
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  onBeforeClose: handler => {
    const listener = async (_event: Electron.IpcRendererEvent, token: number) =>
      ipcRenderer.send('workbench:close-ready', token, await handler().catch(() => false));
    ipcRenderer.on('workbench:before-close', listener);
    return () => { ipcRenderer.removeListener('workbench:before-close', listener); };
  },
  onMaintenance: handler => {
    const listener = (_event: Electron.IpcRendererEvent, error?: string) => handler(error);
    ipcRenderer.on('workbench:maintenance', listener);
    return () => { ipcRenderer.removeListener('workbench:maintenance', listener); };
  },
}));
