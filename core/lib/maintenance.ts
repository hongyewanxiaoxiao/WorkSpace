import type { DatabaseManager } from '../db/database';
import { deliverNewReminders } from './reminders';

export function createMaintenance(
  db: DatabaseManager,
  notify: (title: string, body: string) => boolean | Promise<boolean>,
  publish: (error?: string) => void,
) {
  let lastError = '';
  let running = false;
  let pending = false;
  let refreshRequested = false;
  const describe = (error: unknown) => error instanceof Error ? error.message : String(error);

  async function scan() {
    const refresh = refreshRequested;
    refreshRequested = false;
    const errors: string[] = [];
    let backedUp = false;
    try { backedUp = db.checkDailyAutoBackup(); }
    catch (error) { errors.push('自动备份未完成：' + describe(error)); }
    try {
      await deliverNewReminders(db, messages => {
        const more = messages.length > 3 ? `\n另有 ${messages.length - 3} 项，打开工作台查看。` : '';
        return notify('家人与纪念日', (messages.slice(0, 3).join('\n') + more).slice(0, 255));
      });
    } catch (error) { errors.push('纪念日提醒未完成：' + describe(error)); }

    const message = errors.join('\n');
    if (refresh || backedUp || message !== lastError) publish(message && message !== lastError ? message : undefined);
    lastError = message;
  }
  return async (resumed = false) => {
    refreshRequested ||= resumed;
    pending = true;
    if (running) return;
    running = true;
    try {
      while (pending) {
        pending = false;
        await scan();
      }
    } finally { running = false; }
  };
}
