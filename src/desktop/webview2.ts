import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { decode, encode } from './base64';
import { createWorkbenchAPI } from '../../core/api';
import { DatabaseManager, type DatabaseStorage } from '../../core/db/database';
import { registerHandlers } from '../../core/handlers';
import { createMaintenance } from '../../core/lib/maintenance';

type NativeEvent =
  | { eventName: 'visibility'; visible: boolean }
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
      return () => { listeners.delete(listener); };
    },
  };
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
    copyLegacyBackups: (wallpaper: string | null) => call('copyLegacyBackups', wallpaper ?? '') || null,
    writeDatabase: bytes => { call('writeDatabase', '', encode(bytes)); },
    writeBackup: (name, bytes) => { call('writeBackup', name, encode(bytes)); },
    backupModified: name => {
      const modified = call('backupModified', name);
      return modified ? new Date(modified) : null;
    },
    pruneAutoBackups: cutoff => { call('pruneAutoBackups', cutoff); },
    exportBackup: (token, bytes) => { call('exportBackup', token, encode(bytes)); },
    exportFull: (token,bytes,media) => {call('exportFull',token,(media ?? '')+'\n'+encode(bytes));},
    stageFull: token => {
      const response=call('stageFull',token), divider=response.indexOf('\n');
      if (divider < 0) throw new Error('备份暂存响应无效');
      return {media:response.slice(0,divider)||null,bytes:decode(response.slice(divider+1))};
    },
    installFull: () => call('installFull') || null,
    finishFull: committed => {call('finishFull',committed?'commit':'rollback');},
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

    const maintenanceHandlers = new Set<(error?: string) => void>();
    const handlers = new Map<string, WorkbenchHandler>();
    const describe = (error: unknown) => error instanceof Error ? error.message : String(error);
    const runMaintenance = createMaintenance(db,
      (title, body) => host.request<boolean>('system:notify', title.slice(0, 63), body.slice(0, 255)),
      error => { for (const listener of maintenanceHandlers) listener(error); });

    let syncingTray: Promise<void> | null = null;
    let traySyncPending = false;
    function syncTray(): Promise<void> {
      traySyncPending = true;
      if (syncingTray) return syncingTray;
      syncingTray = (async () => {
        while (traySyncPending) {
          traySyncPending = false;
          try {
            const [settings] = db.query("SELECT minimize_to_tray, close_to_tray, launch_at_startup, startup_silent_to_tray FROM app_settings WHERE id = 'settings';");
            await host.request('tray:configure', Boolean(settings?.minimize_to_tray), Boolean(settings?.close_to_tray), Boolean(settings?.startup_silent_to_tray && settings?.launch_at_startup));
            await host.request('startup:configure', Boolean(settings?.launch_at_startup));
          } catch (error) {
            for (const listener of maintenanceHandlers) listener(`托盘设置更新失败：${describe(error)}`);
          }
        }
      })().finally(() => { syncingTray = null; });
      return syncingTray;
    }

    registerHandlers(db, (channel, handler) => handlers.set(channel, handler), {
      chooseWallpaper: preview => host.request<string | null>('wallpaper:choose', preview),
      copyWallpaperDraft: name => host.request<string>('wallpaper:copyDraft', name),
      discardWallpaper: name => host.request('wallpaper:discard', name),
      configureStartup: enabled => host.request('startup:configure', enabled),
      chooseExport: filename => host.request<Selection | null>('backup:chooseExport', filename),
      chooseImport: () => host.request<Selection | null>('backup:chooseImport'),
      openDataDirectory: () => host.request('system:openDataDirectory'),
      notify: (title, body) => host.request<boolean>('system:notify', title.slice(0, 63), body.slice(0, 255)),
      openExternal: url => host.request('system:openExternal', url),
    }, change => {
      if (change === 'settings') void syncTray().then(() => runMaintenance());
      else if (change === 'maintenance') void runMaintenance();
    });

    window.electronAPI = createWorkbenchAPI({
      setTitleBarColors: (background, text, dark) => host.request('window:setTitleBarColors', background, text, dark),
      invoke: async (channel, ...args) => {
        const handler = handlers.get(channel);
        if (!handler) throw new Error('此工作台操作不可用');
        return handler(...args);
      },
      onBeforeClose: handler => host.subscribe(event => {
        if (event.eventName === 'beforeClose')
          void handler().catch(() => false).then(saved => host.request('close:ready', event.token, saved))
            .catch(error => console.error(error));
      }),
      onMaintenance: handler => {
        maintenanceHandlers.add(handler);
        return () => { maintenanceHandlers.delete(handler); };
      },
    });

    host.subscribe(event => {
      if (event.eventName === 'visibility') {
        document.documentElement.dataset.hostHidden = String(!event.visible);
        window.dispatchEvent(new Event('workbench-visibility'));
      } else if (event.eventName === 'maintenance') {
        void runMaintenance(event.resumed);
      }
    });

    await syncTray();
    return async () => {
      await host.request('app:ready');
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    void host.request('app:failed', `请检查工作台数据目录和备份。\n\n${detail}`.slice(0, 5000))
      .catch(failure => console.error(failure));
    throw error;
  }
}
