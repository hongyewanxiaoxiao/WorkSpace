import { DatabaseManager } from './db/database';
import { formatDateYMD } from './lib/lunar';

import { registerLedger } from './ledger';
import { displayAIProviderName, getNextWeeklyReset } from './ai-providers';
import { checkRecordList, encodeRecordList } from './recordLists';
import { appearanceDefaults, checkAppearance, mediaName, readWallpaperCrop, wallpaperDraftName, isWallpaperCrop, type WallpaperCrop } from './appearance';

type BackupSelection = { token: string; path: string };
export interface DesktopActions {
  chooseWallpaper(preview: boolean): Promise<string | null>;
  copyWallpaperDraft(name: string): Promise<string>;
  discardWallpaper(name: string): Promise<void>;
  configureStartup(enabled: boolean): Promise<void>;
  chooseExport(defaultFile: string): Promise<BackupSelection | null>;
  chooseImport(): Promise<BackupSelection | null>;
  openDataDirectory(): Promise<void>;
  notify(title: string, body: string): Promise<boolean>;
  openExternal(url: string): Promise<void>;
}

type Handler = (...args: any[]) => Promise<unknown>;
export type DesktopChange = 'settings' | 'maintenance' | 'theme';

interface Quota {
  used_5h: number;
  reset_5h_at: string | null;
  used_weekly: number;
  reset_weekly_at: string | null;
  reset_weekly_day: number;
}

function searchTerm(query: string): string {
  return '%' + query.trim().replace(/[!_%]/g, '!$&') + '%';
}

function requireObject(value: unknown): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('操作参数无效');
  return value as Record<string, any>;
}

function requireText(value: unknown, message: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(message);
  return value.trim();
}

function flagValue(value: unknown, fallback: 0 | 1 = 0): 0 | 1 {
  if (value === undefined) return fallback;
  return value ? 1 : 0;
}

function normalizeFlags(values: Record<string, unknown>, keys: readonly string[]) {
  for (const key of keys) {
    if (typeof values[key] === 'boolean') values[key] = Number(values[key]);
  }
}

function checkBirthYear(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 9999)
    throw new Error('请选择有效的年份');
  return value;
}

function taskChoice(field: 'status' | 'priority', value: unknown): string {
  const choices = field === 'status' ? ['todo', 'in_progress', 'completed'] : ['low', 'medium', 'high', 'urgent'];
  if (typeof value !== 'string' || !choices.includes(value))
    throw new Error(field === 'status' ? '任务状态无效' : '任务优先级无效');
  return value;
}

function checkFamilyDate(item: {month: number; day: number; calendar_type?: string}) {
  const calendar = item.calendar_type ?? 'solar';
  const lastDay = calendar === 'lunar' ? 30 : new Date(2000, item.month, 0).getDate();
  if (!['lunar','solar'].includes(calendar) || !Number.isInteger(item.month) || item.month < 1 || item.month > 12 ||
      !Number.isInteger(item.day) || item.day < 1 || item.day > lastDay) throw new Error('请选择有效的月份和日期');
}

function checkQuotaInput(values: Record<string, any>) {
  for (const key of ['limit_5h','limit_weekly','used_5h','used_weekly']) {
    const n = values[key];
    if (n !== undefined && (!Number.isSafeInteger(n) || n < 0)) throw new Error('额度和使用量须为非负整数');
  }
  const hours = values.window_5h_hours, day = values.reset_weekly_day;
  if (hours !== undefined && (!Number.isFinite(hours) || hours <= 0 || hours > 8760)) throw new Error('倒计时时长无效');
  if (day !== undefined && (!Number.isInteger(day) || day < 1 || day > 7)) throw new Error('每周重置日无效');
}

function encodeLeadDays(value: unknown): string {
  checkRecordList('remind_days', value);
  return JSON.stringify([...new Set(value as number[])].sort((a,b)=>b-a));
}

function currentQuota(provider: Quota, now: Date) {
  const expiry5h = provider.reset_5h_at && Date.parse(provider.reset_5h_at);
  const expiryWeekly = provider.reset_weekly_at && Date.parse(provider.reset_weekly_at);
  const expired5h = !!provider.reset_5h_at && (!expiry5h || expiry5h <= now.getTime());
  const expiredWeekly = !!provider.reset_weekly_at && (!expiryWeekly || expiryWeekly <= now.getTime());
  return {
    used_5h: expired5h ? 0 : provider.used_5h,
    reset_5h_at: expired5h ? null : provider.reset_5h_at,
    used_weekly: expiredWeekly ? 0 : provider.used_weekly,
    reset_weekly_at: expiryWeekly && !expiredWeekly
      ? provider.reset_weekly_at
      : getNextWeeklyReset(provider.reset_weekly_day || 1, now),
  };
}

export function registerHandlers(
  db: DatabaseManager,
  handle: (channel: string, handler: Handler) => void,
  desktop: DesktopActions,
  onDesktopChange: (change: DesktopChange) => void,
): void {

  registerLedger(db, handle);
  // A native login-item write yields. Queue its dependent preference writes and database restores in call order.
  let settingsWrites = Promise.resolve();
  function inSettingsOrder<T>(operation: () => Promise<T> | T): Promise<T> {
    const result = settingsWrites.then(operation);
    settingsWrites = result.then(() => {}, () => {});
    return result;
  }

  function updateRecord(table: string, id: string, values: Record<string, unknown>, allowed: string[], now: string) {
    const keys = allowed.filter(key => values[key] !== undefined);
    const sets = ['updated_at = ?', ...keys.map(key => key + ' = ?')];
    db.run(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, [now, ...keys.map(key => values[key]), id], true);
    return { success: true };
  }

  // Deleting an archived record moves it to the same trash view as an active record.
  function listFilter(rawFilters: unknown, exact: string[], search: string[]) {
    const filters = (rawFilters && typeof rawFilters === 'object' ? rawFilters : {}) as Record<string, unknown>;
    const clauses = [], params: unknown[] = [];
    for (const key of ['is_deleted', 'is_archived', ...exact]) {
      const value = filters[key];
      if (value !== undefined && value !== '' && value !== '全部') {
        clauses.push(key + ' = ?');
        params.push(value);
      }
    }
    if (filters.is_deleted === undefined && !filters.includeDeleted) clauses.push('is_deleted = 0');
    if (filters.is_archived === undefined && !filters.includeArchived && filters.is_deleted !== 1)
      clauses.push(filters.includeDeleted ? '(is_archived = 0 OR is_deleted = 1)' : 'is_archived = 0');
    if (typeof filters.search === 'string' && filters.search.trim()) {
      const term = searchTerm(filters.search);
      clauses.push('(' + search.map(key => key + " LIKE ? ESCAPE '!'").join(' OR ') + ')');
      params.push(...search.map(() => term));
    }
    return { where: clauses.length ? ' WHERE ' + clauses.join(' AND ') : '', params };
  }

  handle('task:getAll', async (filters = {}) => {
    const {where, params} = listFilter(filters, ['status','category','project'], ['title','description','tags']);
    return db.query(`SELECT * FROM tasks${where} ORDER BY
      CASE WHEN status='completed' THEN 1 ELSE 0 END, CASE WHEN plan_date IS NULL OR plan_date='' THEN 1 ELSE 0 END,
      plan_date, CASE priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END, created_at DESC`, params)
      .map(r => ({...r, tags: JSON.parse(r.tags || '[]'), subtasks: JSON.parse(r.subtasks || '[]')}));
  });

  handle('task:create', async (rawTask: any) => {
    const task = requireObject(rawTask);
    const now = new Date().toISOString();
    const id = task.id || "task_" + crypto.randomUUID();
    const success = db.run(
      `INSERT INTO tasks (
        id, title, description, category, project, priority, status,
        plan_date, due_date, completed_at, is_archived, is_deleted,
        tags, subtasks, source_note_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        id,
        requireText(task.title, '请输入任务标题'),
        task.description || '',
        task.category || '工作',
        task.project || null,
        taskChoice('priority', task.priority === undefined ? 'medium' : task.priority),
        taskChoice('status', task.status === undefined ? 'todo' : task.status),
        task.plan_date || null,
        task.due_date || null,
        task.status === 'completed' ? task.completed_at || now : null,
        flagValue(task.is_archived, 0),
        0,
        encodeRecordList('tags', task.tags),
        encodeRecordList('subtasks', task.subtasks),
        task.source_note_id || null,
        now,
        now,
      ]
    );
    return { success, id };
  });

  handle('task:update', async (id: string, rawUpdates: any) => {
    const updates = requireObject(rawUpdates);
    const now = new Date().toISOString();
    const values: Record<string, unknown> = { ...updates };
    if (updates.title !== undefined) values.title = requireText(updates.title, '请输入任务标题');
    for (const field of ['status','priority'] as const)
      if (updates[field] !== undefined) values[field] = taskChoice(field, updates[field]);
    if (updates.status !== undefined && updates.completed_at === undefined) {
      values.completed_at = updates.status === 'completed' ?
        db.query('SELECT completed_at FROM tasks WHERE id=?', [id])[0]?.completed_at || now : null;
    }
    if (updates.tags !== undefined) values.tags = encodeRecordList('tags', updates.tags);
    if (updates.subtasks !== undefined) values.subtasks = encodeRecordList('subtasks', updates.subtasks);
    normalizeFlags(values, ['is_archived', 'is_deleted']);
    return updateRecord('tasks', id, values, ['title','description','category','project','priority','status',
      'plan_date','due_date','completed_at','is_archived','is_deleted','tags','subtasks','source_note_id'], now);
  });

  handle('task:toggleStatus', async (id: string, status: string) => {
    taskChoice('status', status);
    const now = new Date().toISOString();
    const success = db.run(
      "UPDATE tasks SET status = ?, completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, ?) ELSE NULL END, updated_at = ? WHERE id = ?;",
      [status, status, now, now, id],
      true
    );
    return { success };
  });

  handle('task:delete', async (id: string, permanent: boolean = false) => {
    if (permanent) {
      const success = db.run('DELETE FROM tasks WHERE id = ?;', [id], true);
      return { success };
    } else {
      const now = new Date().toISOString();
      const success = db.run('UPDATE tasks SET is_deleted = 1, updated_at = ? WHERE id = ?;', [now, id], true);
      return { success };
    }
  });

  handle('task:restore', async (id: string) => {
    const now = new Date().toISOString();
    const success = db.run('UPDATE tasks SET is_deleted = 0, updated_at = ? WHERE id = ?;', [now, id], true);
    return { success };
  });

  handle('task:emptyTrash', async () => {
    const success = db.run('DELETE FROM tasks WHERE is_deleted = 1;');
    return { success };
  });

  // ================= NOTES =================
  handle('note:getAll', async (filters = {}) => {
    const {where, params} = listFilter(filters, ['category','is_pinned'], ['title','content','tags']);
    return db.query(`SELECT * FROM notes${where} ORDER BY is_pinned DESC, updated_at DESC`, params)
      .map(r => ({...r, tags: JSON.parse(r.tags || '[]')}));
  });

  handle('note:save', async (rawNote: any) => {
    const note = requireObject(rawNote);
    if (note.note_type !== undefined && note.note_type !== 'text' && note.note_type !== 'checklist')
      throw new Error('笔记类型无效');
    const now = new Date().toISOString();
    if (!note.id) {
      // Create new
      const id = "note_" + crypto.randomUUID();
      const success = db.run(
        `INSERT INTO notes (
          id, title, content, category, tags, is_pinned, is_archived,
          is_deleted, note_type, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          id,
          note.title || '',
          note.content || '',
          note.category || '收件箱',
          encodeRecordList('tags', note.tags),
          flagValue(note.is_pinned, 0),
          flagValue(note.is_archived, 0),
          0,
          note.note_type || 'text',
          now,
          now,
        ]
      );
      return { success, id };
    } else {
      const values: Record<string, unknown> = { ...note };
      if (note.tags !== undefined) values.tags = encodeRecordList('tags', note.tags);
      normalizeFlags(values, ['is_pinned', 'is_archived', 'is_deleted']);
      return { ...updateRecord('notes', note.id, values,
        ['title','content','category','tags','is_pinned','is_archived','is_deleted','note_type'], now), id: note.id };
    }
  });

  handle('note:delete', async (id: string, permanent: boolean = false) => {
    if (permanent) {
      const success = db.run('DELETE FROM notes WHERE id = ?;', [id], true);
      return { success };
    } else {
      const now = new Date().toISOString();
      const success = db.run('UPDATE notes SET is_deleted = 1, updated_at = ? WHERE id = ?;', [now, id], true);
      return { success };
    }
  });

  // ================= FAMILY & ANNIVERSARIES =================
  handle('family:getAll', async () => {
    const rows = db.query('SELECT * FROM family_members ORDER BY month ASC, day ASC;');
    return rows.map((r) => ({
      ...r,
      remind_days: !r.remind_days ? null : JSON.parse(r.remind_days),
    }));
  });

  handle('family:create', async (rawItem: any) => {
    const item = requireObject(rawItem);
    const now = new Date().toISOString();
    const name = requireText(item.name, '请输入姓名或纪念日名称');
    const relationship = typeof item.relationship === 'string' && item.relationship.trim() ? item.relationship.trim() : '家人';
    const calendarType = item.calendar_type || 'solar';
    checkFamilyDate({ month: item.month, day: item.day, calendar_type: calendarType });
    const birthYear = checkBirthYear(item.birth_year);
    const id = item.id || "family_" + crypto.randomUUID();
    const success = db.run(
      `INSERT INTO family_members (
        id, name, relationship, is_anniversary, calendar_type, month, day,
        birth_year, is_leap_month, repeat_yearly, remind_days, notes,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        id,
        name,
        relationship,
        flagValue(item.is_anniversary, 0),
        calendarType,
        item.month,
        item.day,
        birthYear,
        calendarType === 'lunar' ? flagValue(item.is_leap_month, 0) : 0,
        flagValue(item.repeat_yearly, 1),
        item.remind_days == null ? null : encodeLeadDays(item.remind_days),
        item.notes || '',
        now,
        now,
      ]
    );
    setTimeout(onDesktopChange, 0, 'maintenance');
    return { success, id };
  });

  handle('family:update', async (id: string, rawUpdates: any) => {
    const updates = requireObject(rawUpdates);
    const values: Record<string, unknown> = { ...updates };
    if (updates.name !== undefined) values.name = requireText(updates.name, '请输入姓名或纪念日名称');
    if (updates.relationship !== undefined) {
      values.relationship = typeof updates.relationship === 'string' && updates.relationship.trim()
        ? updates.relationship.trim() : '家人';
    }
    if (updates.birth_year !== undefined) values.birth_year = checkBirthYear(updates.birth_year);
    if (updates.month !== undefined || updates.day !== undefined || updates.calendar_type !== undefined) {
      const [stored] = db.query('SELECT month,day,calendar_type FROM family_members WHERE id=?', [id]);
      if (!stored) throw new Error('记录已不存在，请刷新后重试');
      checkFamilyDate({...stored, ...updates});
      if ((updates.calendar_type ?? stored.calendar_type) === 'solar' && updates.is_leap_month === undefined)
        values.is_leap_month = 0;
    }
    if (updates.remind_days !== undefined)
      values.remind_days = updates.remind_days === null ? null : encodeLeadDays(updates.remind_days);
    normalizeFlags(values, ['is_anniversary', 'is_leap_month', 'repeat_yearly']);
    const result = updateRecord('family_members', id, values, ['name','relationship','is_anniversary','calendar_type','month','day',
      'birth_year','is_leap_month','repeat_yearly','remind_days','notes'], new Date().toISOString());
    if (['calendar_type','month','day','birth_year','is_leap_month','repeat_yearly','remind_days'].some(key => updates[key] !== undefined))
      setTimeout(onDesktopChange, 0, 'maintenance');
    return result;
  });

  handle('family:delete', async (id: string) => {
    if (!db.query('SELECT 1 FROM family_members WHERE id=?',[id]).length) throw new Error('记录已不存在，请刷新后重试');
    db.runBatch([
      ['DELETE FROM anniversary_reminders WHERE member_id=?',[id]],
      ['DELETE FROM family_members WHERE id=?',[id]],
    ]);
    return {success:true};
  });

  // ================= AI CONSOLE (AI 控制台) =================
  handle('ai:getAll', async () => {
    const now = new Date();
    const rows = db.query<any>('SELECT * FROM ai_providers ORDER BY is_pinned DESC, sort_order ASC, created_at ASC;');
    const changed: [string, any[]][] = [];
    const providers = rows.map(row => {
      const name = displayAIProviderName(row.provider_type, row.name);
      const quota = currentQuota(row, now);
      if (Object.entries(quota).some(([key, value]) => row[key] !== value)) {
        changed.push([
          'UPDATE ai_providers SET used_5h = ?, reset_5h_at = ?, used_weekly = ?, reset_weekly_at = ?, updated_at = ? WHERE id = ?;',
          [quota.used_5h, quota.reset_5h_at, quota.used_weekly, quota.reset_weekly_at, now.toISOString(), row.id],
        ]);
        return { ...row, ...quota, name, updated_at: now.toISOString() };
      }
      return name === row.name ? row : { ...row, name };
    });
    db.runBatch(changed);
    return providers;
  });

  handle('ai:create', async (rawItem: any) => {
    const item = requireObject(rawItem);
    const now = new Date().toISOString();
    const name = requireText(item.name, '请输入 AI 服务商名称');
    checkQuotaInput(item);
    const id = item.id || "ai_" + crypto.randomUUID();
    const nextWeekly = getNextWeeklyReset(item.reset_weekly_day || 1, new Date(now));

    const success = db.run(
      `INSERT INTO ai_providers (
        id, name, provider_type, icon, color, website_url, model_name,
        window_5h_hours, limit_5h, used_5h, reset_5h_at,
        limit_weekly, used_weekly, reset_weekly_day, reset_weekly_at,
        notes, is_pinned, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        id,
        name,
        item.provider_type || 'custom',
        item.icon || '🤖',
        item.color || 'blue',
        item.website_url || '',
        item.model_name || '',
        item.window_5h_hours !== undefined ? item.window_5h_hours : 5,
        item.limit_5h !== undefined ? item.limit_5h : 45,
        item.used_5h || 0,
        item.reset_5h_at || null,
        item.limit_weekly !== undefined ? item.limit_weekly : 300,
        item.used_weekly || 0,
        item.reset_weekly_day || 1,
        item.reset_weekly_at || nextWeekly,
        item.notes || '',
        flagValue(item.is_pinned, 0),
        item.sort_order || 0,
        now,
        now,
      ]
    );

    return { success, id };
  });

  handle('ai:update', async (id: string, rawUpdates: any) => {
    const updates = requireObject(rawUpdates);
    checkQuotaInput(updates);
    if (updates.name !== undefined) updates.name = requireText(updates.name, '请输入 AI 服务商名称');
    const now = new Date().toISOString();
    const [provider] = db.query('SELECT * FROM ai_providers WHERE id = ?;', [id]);
    if (!provider) return { success: false, message: '服务商不存在' };
    const quota = currentQuota(provider, new Date(now));
    const newDay = updates.reset_weekly_day ?? provider.reset_weekly_day;
    const valuesToSave: Record<string, unknown> = { ...quota };
    for (const [key, value] of Object.entries(updates)) {
      if (value !== undefined) valuesToSave[key] = value;
    }
    if (newDay !== provider.reset_weekly_day) {
      valuesToSave.reset_weekly_at = getNextWeeklyReset(newDay, new Date(now));
    }
    normalizeFlags(valuesToSave, ['is_pinned']);
    return updateRecord('ai_providers', id, valuesToSave, ['name','provider_type','icon','color','website_url','model_name',
      'window_5h_hours','limit_5h','used_5h','reset_5h_at','limit_weekly','used_weekly','reset_weekly_day',
      'reset_weekly_at','notes','is_pinned','sort_order'], now);
  });

  handle('ai:delete', async (id: string) => {
    const success = db.run('DELETE FROM ai_providers WHERE id = ?;', [id], true);
    return { success };
  });

  handle('ai:recordUsage', async (id: string, count: number = 1, applyWeekly: boolean = true) => {
    if (!Number.isSafeInteger(count) || count <= 0) return { success: false, message: '使用次数须为正整数' };
    const now = new Date();
    const rows = db.query<any>('SELECT * FROM ai_providers WHERE id = ?;', [id]);
    if (rows.length === 0) return { success: false, message: '服务商不存在' };

    const p = rows[0];
    const quota = currentQuota(p, now);
    const newUsed5h = quota.used_5h + count;
    const newUsedWeekly = quota.used_weekly + (applyWeekly ? count : 0);
    if (!Number.isSafeInteger(newUsed5h) || !Number.isSafeInteger(newUsedWeekly)) throw new Error('累计使用次数超出精确计算范围');

    // Start 5h window if not active or already expired
    let newReset5hAt = quota.reset_5h_at;
    if (!newReset5hAt) {
      const windowMs = (p.window_5h_hours || 5) * 3600 * 1000;
      newReset5hAt = new Date(now.getTime() + windowMs).toISOString();
    }

    const success = db.run(
      'UPDATE ai_providers SET used_5h = ?, reset_5h_at = ?, used_weekly = ?, reset_weekly_at = ?, updated_at = ? WHERE id = ?;',
      [newUsed5h, newReset5hAt, newUsedWeekly, quota.reset_weekly_at, now.toISOString(), id]
    );

    return { success, used_5h: newUsed5h, reset_5h_at: newReset5hAt, used_weekly: newUsedWeekly };
  });

  handle('ai:reset5h', async (id: string) => {
    const now = new Date().toISOString();
    const success = db.run(
      'UPDATE ai_providers SET used_5h = 0, reset_5h_at = NULL, updated_at = ? WHERE id = ?;',
      [now, id], true
    );
    return { success };
  });

  handle('ai:start5hCountdown', async (id: string, customHours?: number, setFull: boolean = false) => {
    const now = new Date();
    const rows = db.query<any>('SELECT * FROM ai_providers WHERE id = ?;', [id]);
    if (rows.length === 0) return { success: false, message: '服务商不存在' };

    const p = rows[0];
    const windowHours = customHours !== undefined ? customHours : (p.window_5h_hours || 5);
    if (!Number.isFinite(windowHours) || windowHours <= 0 || windowHours > 8760) {
      return { success: false, message: '倒计时时长无效' };
    }
    const newReset5hAt = new Date(now.getTime() + windowHours * 3600 * 1000).toISOString();
    const newUsed5h = setFull ? p.limit_5h : (currentQuota(p, now).used_5h || 0);

    const success = db.run(
      'UPDATE ai_providers SET used_5h = ?, reset_5h_at = ?, updated_at = ? WHERE id = ?;',
      [newUsed5h, newReset5hAt, now.toISOString(), id]
    );
    return { success, reset_5h_at: newReset5hAt, used_5h: newUsed5h };
  });

  handle('ai:resetWeekly', async (id: string) => {
    const now = new Date().toISOString();
    const rows = db.query<any>('SELECT reset_weekly_day FROM ai_providers WHERE id = ?;', [id]);
    if (!rows.length) throw new Error('服务商不存在');
    const nextWeekly = getNextWeeklyReset(rows[0].reset_weekly_day, new Date(now));

    const success = db.run(
      'UPDATE ai_providers SET used_weekly = 0, reset_weekly_at = ?, updated_at = ? WHERE id = ?;',
      [nextWeekly, now, id]
    );
    return { success };
  });

  // ================= PROFILE =================
  handle('profile:get', async () => {
    const rows = db.query('SELECT * FROM user_profile WHERE id = ?;', ['current_user']);
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      ...r,
      links: r.links ? JSON.parse(r.links) : [],
      custom_fields: r.custom_fields ? JSON.parse(r.custom_fields) : [],
    };
  });

  handle('profile:update', async (rawProfile: any) => {
    const profile = requireObject(rawProfile);
    const values: Record<string, unknown> = { ...profile };
    if (profile.avatar !== undefined) values.avatar = profile.avatar || '👨‍💻';
    if (profile.nickname !== undefined) values.nickname = profile.nickname || '工作台主人';
    if (profile.links !== undefined) values.links = encodeRecordList('links', profile.links);
    if (profile.custom_fields !== undefined) values.custom_fields = encodeRecordList('custom_fields', profile.custom_fields);
    return updateRecord('user_profile','current_user',values,['avatar','nickname','profession','bio','contact','links','custom_fields'],
      new Date().toISOString());
  });

  // ================= SETTINGS =================
  handle('settings:get', async () => {
    const rows = db.query('SELECT * FROM app_settings WHERE id = ?;', ['settings']);
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      ...r,
      wallpaper_crop: readWallpaperCrop(r.wallpaper_crop),
      minimize_to_tray: Boolean(r.minimize_to_tray),
      close_to_tray: Boolean(r.close_to_tray),
      launch_at_startup: Boolean(r.launch_at_startup),
      startup_silent_to_tray: Boolean(r.startup_silent_to_tray),
      smart_glass: Boolean(r.smart_glass),
      wallpaper_accent: Boolean(r.wallpaper_accent),
      lightweight: Boolean(r.lightweight),
      finance_private: Boolean(r.finance_private),
      notify_system: Boolean(r.notify_system),
      has_cleared_demo_data: Boolean(r.has_cleared_demo_data),
      auto_backup: Boolean(r.auto_backup),
      notify_lead_days: r.notify_lead_days ? JSON.parse(r.notify_lead_days) : [7, 3, 1, 0],
      data_directory: db.getDataDir(),
      db_file_path: db.getDbPath(),
    };
  });

  async function discardReplacedWallpaper(old: string, current: string) {
    if (old === current || !mediaName.test(old)) return;
    try { await desktop.discardWallpaper(old); }
    catch (error) { console.warn('新壁纸已保存，旧壁纸文件暂未移除', error); }
  }

  async function applyWallpaper(name: string, crop: WallpaperCrop | null) {
    const [{ wallpaper }] = db.query("SELECT wallpaper FROM app_settings WHERE id='settings'");
    updateRecord('app_settings', 'settings', { wallpaper: name, wallpaper_crop: crop ? JSON.stringify(crop) : '' },
      ['wallpaper', 'wallpaper_crop'], new Date().toISOString());
    await discardReplacedWallpaper(wallpaper, name);
  }

  let wallpaperDraft: string | null = null;
  async function discardDraft(name: string) {
    try { await desktop.discardWallpaper(name); }
    catch (error) { console.warn('壁纸预览文件将在下次启动时清理', error); }
  }

  handle('settings:importWallpaper', async (preview = false) => {
    const name = await desktop.chooseWallpaper(preview === true);
    if (!name) return null;
    return inSettingsOrder(async () => {
      if (preview === true) {
        if (!wallpaperDraftName.test(name)) throw new Error('壁纸预览文件无效');
        if (wallpaperDraft) await discardDraft(wallpaperDraft);
        wallpaperDraft = name;
      } else {
        checkAppearance({ wallpaper: name });
        try { await applyWallpaper(name, null); }
        catch (error) {
          await discardDraft(name);
          throw error;
        }
      }
      return name;
    });
  });

  handle('settings:finishWallpaperDraft', async (draft: string, crop: unknown) => inSettingsOrder(async () => {
    if (!wallpaperDraft || draft !== wallpaperDraft) throw new Error('壁纸预览已失效，请重新导入');
    if (crop !== null) {
      if (!isWallpaperCrop(crop)) throw new Error('壁纸裁切参数无效');
      const name = await desktop.copyWallpaperDraft(draft);
      try { await applyWallpaper(name, crop); }
      catch (error) {
        await discardDraft(name);
        throw error;
      }
    }
    wallpaperDraft = null;
    await discardDraft(draft);
    return { success: true };
  }));

  handle('settings:update', async rawSettings => inSettingsOrder(async () => {
    const settings = requireObject(rawSettings);
    checkAppearance(settings);
    const [previous] = db.query("SELECT * FROM app_settings WHERE id='settings'");
    const values: Record<string, unknown> = {...settings};
    if (settings.wallpaper_crop != null && !mediaName.test(settings.wallpaper ?? previous.wallpaper))
      throw new Error('请先选择本地壁纸');
    if (settings.wallpaper_crop !== undefined || (settings.wallpaper !== undefined && settings.wallpaper !== previous.wallpaper))
      values.wallpaper_crop = settings.wallpaper_crop ? JSON.stringify(settings.wallpaper_crop) : '';
    if (settings.notify_lead_days !== undefined) values.notify_lead_days = encodeLeadDays(settings.notify_lead_days);
    const fields = ['theme','font_size','accent_color','default_page','sidebar_mode','notify_lead_days','backup_retention_days',
      'minimize_to_tray','close_to_tray','launch_at_startup','startup_silent_to_tray','notify_system','auto_backup','finance_private',
      ...Object.keys(appearanceDefaults)];
    normalizeFlags(values, fields);
    const changes = fields.filter(key => values[key] !== undefined && values[key] !== previous[key]);
    if (!changes.length) return {success:true};
    const syncStartup = changes.includes('launch_at_startup');
    if (syncStartup) await desktop.configureStartup(Boolean(settings.launch_at_startup));
    try { updateRecord('app_settings', 'settings', values, changes, new Date().toISOString()); }
    catch (error) {
      if (syncStartup) {
        try { await desktop.configureStartup(Boolean(previous.launch_at_startup)); }
        catch (rollbackError) { console.error('回滚开机启动项失败', rollbackError); }
      }
      throw error;
    }
    if (settings.wallpaper !== undefined) await discardReplacedWallpaper(previous.wallpaper, settings.wallpaper);
    if (['minimize_to_tray','close_to_tray','launch_at_startup','startup_silent_to_tray'].some(k => changes.includes(k)))
      setTimeout(onDesktopChange, 0, 'settings');
    else if (['notify_system','notify_lead_days','auto_backup','backup_retention_days'].some(k => changes.includes(k)))
      setTimeout(onDesktopChange, 0, 'maintenance');
    if (changes.includes('theme')) setTimeout(onDesktopChange, 0, 'theme');
    return { success: true };
  }));

  handle('settings:clearDemoData', async () => inSettingsOrder(() => db.clearDemoData()));

  handle('settings:resetAll', async () => inSettingsOrder(() => db.resetAllData()));

  // ================= GLOBAL SEARCH =================
  handle('search:global', async (query: string) => {
    if (typeof query !== 'string' || query.trim() === '') return [];
    const term = searchTerm(query);
    const results: any[] = [];

    // Search tasks
    const tasks = db.query(
      `SELECT id, title, description, category, project, tags, plan_date, status, is_archived
       FROM tasks
       WHERE is_deleted = 0 AND (title LIKE ? ESCAPE '!' OR description LIKE ? ESCAPE '!' OR tags LIKE ? ESCAPE '!' OR project LIKE ? ESCAPE '!')
       LIMIT 15;`,
      [term, term, term, term]
    );
    for (const t of tasks) {
      results.push({
        id: t.id,
        type: 'task',
        title: t.title,
        subtitle: `任务 · ${t.category} (${t.status === 'completed' ? '已完成' : t.status === 'in_progress' ? '进行中' : '待办'})${t.is_archived ? ' · 已归档' : ''}`,
        content: t.description || '',
        date: t.plan_date,
        targetPage: 'tasks',
      });
    }

    // Search notes
    const notes = db.query(
      `SELECT id, title, content, category, updated_at, is_archived
       FROM notes
       WHERE is_deleted = 0 AND (title LIKE ? ESCAPE '!' OR content LIKE ? ESCAPE '!' OR tags LIKE ? ESCAPE '!')
       LIMIT 15;`,
      [term, term, term]
    );
    for (const n of notes) {
      results.push({
        id: n.id,
        type: 'note',
        title: n.title || '无标题备忘',
        subtitle: `随手记 · ${n.category}${n.is_archived ? ' · 已归档' : ''}`,
        content: n.content,
        date: n.updated_at ? n.updated_at.slice(0, 10) : undefined,
        targetPage: 'notes',
      });
    }

    // Search family
    const family = db.query(
      `SELECT id, name, relationship, is_anniversary, notes
       FROM family_members
       WHERE name LIKE ? ESCAPE '!' OR relationship LIKE ? ESCAPE '!' OR notes LIKE ? ESCAPE '!'
       LIMIT 10;`,
      [term, term, term]
    );
    for (const f of family) {
      results.push({
        id: f.id,
        type: 'family',
        title: `${f.name} (${f.relationship})`,
        subtitle: f.is_anniversary ? '纪念日' : '家人资料与生日',
        content: f.notes || '',
        targetPage: 'family',
      });
    }

    // Search AI providers
    const aiList = db.query(
      `SELECT id, name, provider_type, model_name, notes, website_url
       FROM ai_providers
       WHERE name LIKE ? ESCAPE '!' OR model_name LIKE ? ESCAPE '!' OR notes LIKE ? ESCAPE '!'
       LIMIT 10;`,
      [term, term, term]
    );
    for (const a of aiList) {
      results.push({
        id: a.id,
        type: 'ai',
        title: displayAIProviderName(a.provider_type, a.name),
        subtitle: `AI 控制台 · ${a.model_name || '大模型供应商'}`,
        content: a.notes || (a.website_url ? `官网: ${a.website_url}` : ''),
        targetPage: 'ai-console',
      });
    }

    for (const a of db.query("SELECT id,name FROM finance_accounts WHERE name LIKE ? ESCAPE '!' OR last_four LIKE ? ESCAPE '!' LIMIT 15",[term,term])) {
      results.push({id:'account/'+a.id,type:'account',title:a.name,subtitle:'记账本 · 账户',content:'',targetPage:'ledger'});
    }
    for (const row of db.query(`SELECT t.*,a.name AS account_name FROM finance_transactions t
      JOIN finance_accounts a ON a.id=t.account_id LEFT JOIN finance_accounts b ON b.id=t.to_account_id
      WHERE t.note LIKE ? ESCAPE '!' OR t.category LIKE ? ESCAPE '!' OR t.merchant LIKE ? ESCAPE '!' OR a.name LIKE ? ESCAPE '!' OR b.name LIKE ? ESCAPE '!'
      ORDER BY t.day DESC,t.rowid DESC LIMIT 25`,[term,term,term,term,term])) {
      results.push({id:'entry/'+row.id,type:'transaction',title:row.merchant || row.note || row.category || '账户转账',
        subtitle:[row.day,row.category || '转账',row.account_name].join(' · '),content:row.note,targetPage:'ledger'});
    }
    return results;
  });

  // ================= BACKUP & RESTORE =================
  handle('backup:exportDialog', async (format: 'full'|'database' = 'database') => {
    const today = formatDateYMD(new Date());
    const choice = await desktop.chooseExport(`workbench_backup_${today}.${format==='full'?'workbench.zip':'db'}`);
    if (!choice) return { success: false, canceled: true, message: '操作已取消' };
    return inSettingsOrder(() => ({ ...db.exportBackup(choice.token, format === 'full'), filePath: choice.path }));
  });

  handle('backup:importDialog', async () => {
    const choice = await desktop.chooseImport();
    if (!choice) return { success: false, canceled: true, message: '操作已取消' };
    const res = await inSettingsOrder(() => db.restoreBackup(choice.token,/\.zip$/i.test(choice.path)));
    if (res.success) setTimeout(onDesktopChange, 0, 'settings');
    return res;
  });

  handle('system:openUserDataDir', async () => {
    await desktop.openDataDirectory();
    return { success: true };
  });

  handle('system:notify', async (title: string, body: string) => desktop.notify(title, body));

  handle('system:openExternal', async (url: string) => {
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return { success: false, message: '请输入完整的网址' };
    }
    if (!['http:', 'https:'].includes(target.protocol)) {
      return { success: false, message: '仅支持 HTTP 或 HTTPS 网址' };
    }
    await desktop.openExternal(target.href);
    return { success: true };
  });
}
