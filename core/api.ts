interface WorkbenchTransport {
  invoke(channel: string, ...args: unknown[]): Promise<any>;
  onBeforeClose(handler: () => Promise<boolean>): () => void;
  onMaintenance(handler: (error?: string) => void): () => void;
}

export function createWorkbenchAPI(transport: WorkbenchTransport) {
  async function mutate(channel: string, ...args: unknown[]) {
    const result = await transport.invoke(channel, ...args);
    if (!result?.success) throw new Error(result?.message || '操作未完成，请重试');
    return result;
  }

  return {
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
      clearDemoData: () => transport.invoke('settings:clearDemoData'),
      resetAll: () => transport.invoke('settings:resetAll'),
    },
    search: {
      global: (query: string) => transport.invoke('search:global', query),
    },
    backup: {
      exportDialog: () => transport.invoke('backup:exportDialog'),
      importDialog: () => transport.invoke('backup:importDialog'),
    },
    system: {
      openUserDataDir: () => transport.invoke('system:openUserDataDir'),
      openExternal: (url: string) => mutate('system:openExternal', url),
      notify: (title: string, body: string) => transport.invoke('system:notify', title, body),
      onBeforeClose: transport.onBeforeClose,
      onMaintenance: transport.onMaintenance,
    },
  };
}

export type WorkbenchAPI = ReturnType<typeof createWorkbenchAPI>;
