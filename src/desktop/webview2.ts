import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { createWorkbenchAPI } from '../../core/api';
import { DatabaseManager, type DatabaseStorage } from '../../core/db/database';
import { registerHandlers } from '../../core/handlers';
import { collectNewReminders } from '../../core/lib/reminders';

type NativeEvent =
  | { eventName: 'beforeClose'; token: string }
  | { eventName: 'maintenance'; resumed: boolean };
type NativeResponse = { id: number; success: boolean; value?: unknown; error?: string };
type StorageProxy = { Call(operation: string, key: string, data: string): string };

interface WebView {
  hostObjects: { sync: { workbenchStorage: StorageProxy } };
  postMessage(message: unknown): void;
  addEventListener(event: 'message', handler: (event: MessageEvent<NativeEvent | NativeResponse>) => void): void;
}

declare global {
  interface Window {
    chrome?: { webview?: WebView };
  }
}

function connect(webview: WebView) {
  let next = 0;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const listeners = new Set<(event: NativeEvent) => void>();

  webview.addEventListener('message', ({ data }) => {
    if (!data || typeof data !== 'object') return;
    if ('eventName' in data) {
      for (const listener of listeners) listener(data);
      return;
    }
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if (data.success) request.resolve(data.value);
    else request.reject(new Error(data.error || '操作未完成，请重试'));
  });

  return {
    request<T = void>(operation: string, ...args: unknown[]): Promise<T> {
      return new Promise((resolve, reject) => {
        const id = ++next;
        pending.set(id, { resolve: value => resolve(value as T), reject });
        try {
          webview.postMessage({ id, operation, args });
        } catch (error) {
          pending.delete(id);
          reject(error);
        }
      });
    },
    subscribe(listener: (event: NativeEvent) => void) {
      listeners.add(listener);
    },
  };
}

function encode(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return btoa(chunks.join(''));
}

function decode(value: string): Uint8Array {
  const raw = atob(value);
  return Uint8Array.from(raw, character => character.charCodeAt(0));
}

function createStorage(proxy: StorageProxy): DatabaseStorage {
  const call = (operation: string, key = '', data = '') => {
    const result = proxy.Call(operation, key, data);
    if (result?.[0] !== '+') throw new Error(result?.slice(1) || '无法访问工作台数据库');
    return result.slice(1);
  };

  return {
    directory: call('directory'),
    databasePath: call('databasePath'),
    open: () => {
      const response = call('readDatabase');
      if (response === 'N') return { source: 'empty' };
      if (response[0] !== 'A' && response[0] !== 'L') throw new Error('无法读取工作台数据库');
      return { source: response[0] === 'A' ? 'active' : 'legacy', bytes: decode(response.slice(1)) };
    },
    copyLegacyBackups: () => { call('copyLegacyBackups'); },
    writeDatabase: bytes => { call('writeDatabase', '', encode(bytes)); },
    writeBackup: (name, bytes) => { call('writeBackup', name, encode(bytes)); },
    backupModified: name => {
      const modified = call('backupModified', name);
      return modified ? new Date(modified) : null;
    },
    pruneAutoBackups: cutoff => { call('pruneAutoBackups', cutoff); },
    exportBackup: (token, bytes) => { call('exportBackup', token, encode(bytes)); },
    readImport: token => decode(call('readImport', token)),
    randomUUID: () => crypto.randomUUID(),
  };
}

type Selection = { token: string; path: string };
type WorkbenchHandler = (...args: unknown[]) => Promise<unknown>;

export async function initializeWebView() {
  const webview = window.chrome?.webview;
  if (!webview) return;
  const host = connect(webview);

  try {
    const db = new DatabaseManager(createStorage(webview.hostObjects.sync.workbenchStorage), () => wasmUrl);
    await db.init();

    const closeHandlers = new Set<() => Promise<boolean>>();
    const maintenanceHandlers = new Set<(error?: string) => void>();
    const handlers = new Map<string, WorkbenchHandler>();
    let lastMaintenanceError = '';
    const describe = (error: unknown) => error instanceof Error ? error.message : String(error);

    async function runMaintenance(resumed = false) {
      const errors: string[] = [];
      let backupChanged = false;
      try {
        backupChanged = db.checkDailyAutoBackup();
      } catch (error) {
        errors.push(`自动备份未完成：${describe(error)}`);
      }
      try {
        const [settings] = db.query("SELECT minimize_to_tray FROM app_settings WHERE id = 'settings';");
        if (settings?.minimize_to_tray) {
          const reminders = collectNewReminders(db);
          if (reminders.length) {
            const more = reminders.length > 3 ? `\n另有 ${reminders.length - 3} 项，打开工作台查看。` : '';
            await host.request('system:notify', '家人与纪念日', (reminders.slice(0, 3).join('\n') + more).slice(0, 255));
          }
        }
      } catch (error) {
        errors.push(`纪念日提醒未完成：${describe(error)}`);
      }
      const message = errors.join('\n');
      if (resumed || backupChanged || message !== lastMaintenanceError) {
        for (const listener of maintenanceHandlers) listener(message === lastMaintenanceError ? undefined : message);
      }
      lastMaintenanceError = message;
    }

    async function syncTray() {
      try {
        const [settings] = db.query("SELECT minimize_to_tray, close_to_tray FROM app_settings WHERE id = 'settings';");
        await host.request('tray:configure', Boolean(settings?.minimize_to_tray), Boolean(settings?.close_to_tray));
      } catch (error) {
        for (const listener of maintenanceHandlers) listener(`托盘设置更新失败：${describe(error)}`);
      }
    }

    registerHandlers(db, (channel, handler) => handlers.set(channel, handler), {
      chooseExport: filename => host.request<Selection | null>('backup:chooseExport', filename),
      chooseImport: () => host.request<Selection | null>('backup:chooseImport'),
      openDataDirectory: () => host.request('system:openDataDirectory'),
      notify: (title, body) => host.request<boolean>('system:notify', title.slice(0, 63), body.slice(0, 255)),
      openExternal: url => host.request('system:openExternal', url),
    }, () => {
      void syncTray().then(() => runMaintenance());
    });

    window.electronAPI = createWorkbenchAPI({
      invoke: async (channel, ...args) => {
        const handler = handlers.get(channel);
        if (!handler) throw new Error('此工作台操作不可用');
        return handler(...args);
      },
      onBeforeClose: handler => {
        closeHandlers.add(handler);
        return () => { closeHandlers.delete(handler); };
      },
      onMaintenance: handler => {
        maintenanceHandlers.add(handler);
        return () => { maintenanceHandlers.delete(handler); };
      },
    });

    host.subscribe(event => {
      if (event.eventName === 'maintenance') {
        void runMaintenance(event.resumed);
      } else if (event.eventName === 'beforeClose') {
        void Promise.all([...closeHandlers].map(handler => Promise.resolve().then(handler)))
          .then(results => results.every(Boolean), () => false)
          .then(saved => host.request('close:ready', event.token, saved))
          .catch(error => console.error(error));
      }
    });

    await syncTray();
    await host.request('app:ready');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    void host.request('app:failed', `请检查工作台数据目录和备份。\n\n${detail}`.slice(0, 5000))
      .catch(failure => console.error(failure));
    throw error;
  }
}
