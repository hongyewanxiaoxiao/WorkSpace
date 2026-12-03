import type { AccountInput, Book, EntryInput } from './finance';
import type { WallpaperCrop } from './appearance';

interface WorkbenchTransport {
  invoke(channel: string, ...args: unknown[]): Promise<any>;
  onBeforeClose(handler: () => Promise<boolean>): () => void;
  onMaintenance(handler: (error?: string) => void): () => void;
  setTitleBarColors?(background: number, text: number, dark: boolean): Promise<void>;
}

export function createWorkbenchAPI(transport: WorkbenchTransport) {
  const pendingWrites = new Set<Promise<boolean>>();
  const draftSavers = new Set<() => Promise<boolean>>();
  let failedWrites = 0;

  function track(request: Promise<any>) {
    const settled = request.then(value => value?.success !== false || value?.canceled === true, () => false);
    pendingWrites.add(settled);
    void settled.then(saved => {
      if (!saved) failedWrites++;
      pendingWrites.delete(settled);
    });
    return request;
  }

  transport.onBeforeClose(async () => {
    const failuresAtStart = failedWrites;
    const drafts = await Promise.allSettled([...draftSavers].map(save => Promise.resolve().then(save)));
    // A draft or another finishing write may submit more work during this close attempt.
    while (pendingWrites.size) await Promise.all(pendingWrites);
    return failuresAtStart === failedWrites && drafts.every(result => result.status === 'fulfilled' && result.value);
  });

  async function checked(channel: string, ...args: unknown[]) {
    const result = await transport.invoke(channel, ...args);
    if (!result?.success) throw new Error(result?.message || '操作未完成，请重试');
    return result;
  }
  const mutate = (channel: string, ...args: unknown[]) => track(checked(channel, ...args));
  const write = (channel: string, ...args: unknown[]) => track(transport.invoke(channel, ...args));

  return {
    ledger: {
      get: (): Promise<Book> => transport.invoke('ledger:get'),
      saveAccount: (id: string | null, item: AccountInput) => mutate('ledger:account', id, item),
      saveEntry: (id: string | null, item: EntryInput) => mutate('ledger:entry', id, item),
      deleteEntry: (id: string) => mutate('ledger:delete', id),
      setBudget: (month: string, amount: number) => mutate('ledger:budget', month, amount),
    },
    tasks: {
      getAll: (filters?: any) => transport.invoke('task:getAll', filters),
      create: (task: any) => mutate('task:create', task),
      update: (id: string, updates: any) => mutate('task:update', id, updates),
      toggleStatus: (id: string, status: string) => mutate('task:toggleStatus', id, status),
      delete: (id: string, permanent?: boolean) => mutate('task:delete', id, permanent),
      restore: (id: string) => mutate('task:restore', id),
      emptyTrash: () => mutate('task:emptyTrash'),
    },
    notes: {
      getAll: (filters?: any) => transport.invoke('note:getAll', filters),
      save: (note: any) => mutate('note:save', note),
      delete: (id: string, permanent?: boolean) => mutate('note:delete', id, permanent),
    },
    family: {
      getAll: () => transport.invoke('family:getAll'),
      create: (item: any) => mutate('family:create', item),
      update: (id: string, updates: any) => mutate('family:update', id, updates),
      delete: (id: string) => mutate('family:delete', id),
    },
    ai: {
      getAll: () => transport.invoke('ai:getAll'),
      create: (provider: any) => mutate('ai:create', provider),
      update: (id: string, updates: any) => mutate('ai:update', id, updates),
      delete: (id: string) => mutate('ai:delete', id),
      recordUsage: (id: string, count?: number, applyWeekly?: boolean) => mutate('ai:recordUsage', id, count, applyWeekly),
      reset5h: (id: string) => mutate('ai:reset5h', id),
      start5hCountdown: (id: string, customHours?: number, setFull?: boolean) => mutate('ai:start5hCountdown', id, customHours, setFull),
      resetWeekly: (id: string) => mutate('ai:resetWeekly', id),
    },
    profile: {
      get: () => transport.invoke('profile:get'),
      update: (profile: any) => mutate('profile:update', profile),
    },
    settings: {
      get: () => transport.invoke('settings:get'),
      update: (settings: any) => mutate('settings:update', settings),
      importWallpaper: (preview = false): Promise<string | null> => write('settings:importWallpaper', preview),
      finishWallpaperDraft: (name: string, crop: WallpaperCrop | null): Promise<{success: true}> =>
        mutate('settings:finishWallpaperDraft', name, crop),
      clearDemoData: () => write('settings:clearDemoData'),
      resetAll: () => write('settings:resetAll'),
    },
    search: {
      global: (query: string) => transport.invoke('search:global', query),
    },
    backup: {
      exportDialog: (format: 'database' | 'full' = 'database') => write('backup:exportDialog',format),
      importDialog: () => write('backup:importDialog'),
    },
    system: {
      setTitleBarColors: transport.setTitleBarColors,
      openUserDataDir: () => transport.invoke('system:openUserDataDir'),
      openExternal: (url: string) => checked('system:openExternal', url),
      notify: (title: string, body: string) => transport.invoke('system:notify', title, body),
      onBeforeClose: (save: () => Promise<boolean>) => {
        draftSavers.add(save);
        return () => { draftSavers.delete(save); };
      },
      onMaintenance: transport.onMaintenance,
    },
  };
}

export type WorkbenchAPI = ReturnType<typeof createWorkbenchAPI>;
