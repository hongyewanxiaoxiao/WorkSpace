import { DatabaseManager } from './db/database';
import { formatDateYMD } from './lib/lunar';

type BackupSelection = { token: string; path: string };
export interface DesktopActions {
  chooseExport(defaultFile: string): Promise<BackupSelection | null>;
  chooseImport(): Promise<BackupSelection | null>;
  openDataDirectory(): Promise<void>;
  notify(title: string, body: string): Promise<boolean>;
  openExternal(url: string): Promise<void>;
}

type Handler = (...args: any[]) => Promise<unknown>;

function getNextWeeklyReset(dayOfWeek: number, now: Date): string {
  const resetDay = Number.isInteger(dayOfWeek) && dayOfWeek >= 1 && dayOfWeek <= 7 ? dayOfWeek : 1;
  const currentDay = now.getDay() || 7;
  const days = ((resetDay - currentDay + 6) % 7) + 1;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toISOString();
}

interface Quota {
  used_5h: number;
  reset_5h_at: string | null;
  used_weekly: number;
  reset_weekly_at: string | null;
  reset_weekly_day: number;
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
  onSettingsChange: () => void,
): void {

  // ================= TASKS =================
  handle('task:getAll', async (filters: {
    status?: string;
    category?: string;
    project?: string;
    is_archived?: number;
    is_deleted?: number;
    includeArchived?: boolean;
    includeDeleted?: boolean;
    search?: string;
  } = {}) => {
    let sql = 'SELECT * FROM tasks WHERE 1=1';
    const params: any[] = [];

    if (filters.is_deleted !== undefined) {
      sql += ' AND is_deleted = ?';
      params.push(filters.is_deleted);
    } else if (!filters.includeDeleted) {
      sql += ' AND is_deleted = 0';
    }

    if (filters.is_archived !== undefined) {
      sql += ' AND is_archived = ?';
      params.push(filters.is_archived);
    } else if (!filters.includeArchived && filters.is_deleted !== 1) {
      sql += filters.includeDeleted ? ' AND (is_archived = 0 OR is_deleted = 1)' : ' AND is_archived = 0';
    }

    if (filters.status) {
      sql += ' AND status = ?';
      params.push(filters.status);
    }

    if (filters.category && filters.category !== '全部') {
      sql += ' AND category = ?';
      params.push(filters.category);
    }

    if (filters.project && filters.project !== '全部') {
      sql += ' AND project = ?';
      params.push(filters.project);
    }

    if (filters.search) {
      sql += ' AND (title LIKE ? OR description LIKE ? OR tags LIKE ?)';
      const term = `%${filters.search}%`;
      params.push(term, term, term);
    }

    sql += ` ORDER BY 
      CASE WHEN status = 'completed' THEN 1 ELSE 0 END ASC,
      CASE WHEN plan_date IS NULL OR plan_date = '' THEN 1 ELSE 0 END ASC,
      plan_date ASC,
      CASE priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END ASC,
      created_at DESC;`;

    const rows = db.query(sql, params);
    return rows.map((r) => ({
      ...r,
      tags: r.tags ? JSON.parse(r.tags) : [],
      subtasks: r.subtasks ? JSON.parse(r.subtasks) : [],
    }));
  });

  handle('task:create', async (task: any) => {
    const now = new Date().toISOString();
    const id = task.id || `task_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const success = db.run(
      `INSERT INTO tasks (
        id, title, description, category, project, priority, status,
        plan_date, due_date, completed_at, is_archived, is_deleted,
        tags, subtasks, source_note_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        id,
        task.title,
        task.description || '',
        task.category || '工作',
        task.project || null,
        task.priority || 'medium',
        task.status || 'todo',
        task.plan_date || null,
        task.due_date || null,
        task.status === 'completed' ? task.completed_at || now : null,
        task.is_archived || 0,
        0,
        JSON.stringify(task.tags || []),
        JSON.stringify(task.subtasks || []),
        task.source_note_id || null,
        now,
        now,
      ]
    );
    return { success, id };
  });

  handle('task:update', async (id: string, updates: any) => {
    const now = new Date().toISOString();
    const currentList = db.query('SELECT * FROM tasks WHERE id = ?;', [id]);
    if (currentList.length === 0) return { success: false, message: '任务不存在' };
    if (updates.status !== undefined && updates.completed_at === undefined) {
      updates.completed_at = updates.status === 'completed' ? currentList[0].completed_at || now : null;
    }

    const fields = [
      'title', 'description', 'category', 'project', 'priority', 'status',
      'plan_date', 'due_date', 'completed_at', 'is_archived', 'is_deleted',
      'tags', 'subtasks', 'source_note_id'
    ];

    const sets: string[] = ['updated_at = ?'];
    const params: any[] = [now];

    for (const key of fields) {
      if (updates[key] !== undefined) {
        sets.push(`${key} = ?`);
        if (key === 'tags' || key === 'subtasks') {
          params.push(JSON.stringify(updates[key]));
        } else {
          params.push(updates[key]);
        }
      }
    }

    params.push(id);
    const success = db.run(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?;`, params);
    return { success };
  });

  handle('task:toggleStatus', async (id: string, status: string) => {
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
      const success = db.run('DELETE FROM tasks WHERE id = ?;', [id]);
      return { success };
    } else {
      const now = new Date().toISOString();
      const success = db.run('UPDATE tasks SET is_deleted = 1, updated_at = ? WHERE id = ?;', [now, id]);
      return { success };
    }
  });

  handle('task:restore', async (id: string) => {
    const now = new Date().toISOString();
    const success = db.run('UPDATE tasks SET is_deleted = 0, updated_at = ? WHERE id = ?;', [now, id]);
    return { success };
  });

  handle('task:emptyTrash', async () => {
    const success = db.run('DELETE FROM tasks WHERE is_deleted = 1;');
    return { success };
  });

  // ================= NOTES =================
  handle('note:getAll', async (filters: {
    category?: string;
    is_archived?: number;
    is_deleted?: number;
    is_pinned?: number;
    search?: string;
    includeArchived?: boolean;
    includeDeleted?: boolean;
  } = {}) => {
    let sql = 'SELECT * FROM notes WHERE 1=1';
    const params: any[] = [];

    if (filters.is_deleted !== undefined) {
      sql += ' AND is_deleted = ?';
      params.push(filters.is_deleted);
    } else if (!filters.includeDeleted) {
      sql += ' AND is_deleted = 0';
    }

    if (filters.is_archived !== undefined) {
      sql += ' AND is_archived = ?';
      params.push(filters.is_archived);
    } else if (!filters.includeArchived && filters.is_deleted !== 1) {
      sql += ' AND is_archived = 0';
    }

    if (filters.category && filters.category !== '全部') {
      sql += ' AND category = ?';
      params.push(filters.category);
    }

    if (filters.is_pinned !== undefined) {
      sql += ' AND is_pinned = ?';
      params.push(filters.is_pinned);
    }

    if (filters.search) {
      sql += ' AND (title LIKE ? OR content LIKE ? OR tags LIKE ?)';
      const term = `%${filters.search}%`;
      params.push(term, term, term);
    }

    sql += ' ORDER BY is_pinned DESC, updated_at DESC;';
    const rows = db.query(sql, params);
    return rows.map((r) => ({
      ...r,
      tags: r.tags ? JSON.parse(r.tags) : [],
    }));
  });

  handle('note:save', async (note: any) => {
    const now = new Date().toISOString();
    if (!note.id) {
      // Create new
      const id = `note_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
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
          JSON.stringify(note.tags || []),
          note.is_pinned || 0,
          note.is_archived || 0,
          0,
          note.note_type || 'text',
          now,
          now,
        ]
      );
      return { success, id };
    } else {
      // Update existing
      const fields = ['title', 'content', 'category', 'tags', 'is_pinned', 'is_archived', 'is_deleted', 'note_type'];
      const sets: string[] = ['updated_at = ?'];
      const params: any[] = [now];

      for (const key of fields) {
        if (note[key] !== undefined) {
          sets.push(`${key} = ?`);
          if (key === 'tags') {
            params.push(JSON.stringify(note[key]));
          } else {
            params.push(note[key]);
          }
        }
      }
      params.push(note.id);
      const success = db.run(`UPDATE notes SET ${sets.join(', ')} WHERE id = ?;`, params, true);
      return { success, id: note.id };
    }
  });

  handle('note:delete', async (id: string, permanent: boolean = false) => {
    if (permanent) {
      const success = db.run('DELETE FROM notes WHERE id = ?;', [id]);
      return { success };
    } else {
      const now = new Date().toISOString();
      const success = db.run('UPDATE notes SET is_deleted = 1, updated_at = ? WHERE id = ?;', [now, id]);
      return { success };
    }
  });

  // ================= FAMILY & ANNIVERSARIES =================
  handle('family:getAll', async () => {
    const rows = db.query('SELECT * FROM family_members ORDER BY month ASC, day ASC;');
    return rows.map((r) => ({
      ...r,
      remind_days: r.remind_days ? JSON.parse(r.remind_days) : [7, 1, 0],
    }));
  });

  handle('family:create', async (item: any) => {
    const now = new Date().toISOString();
    const id = item.id || `family_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const success = db.run(
      `INSERT INTO family_members (
        id, name, relationship, is_anniversary, calendar_type, month, day,
        birth_year, is_leap_month, repeat_yearly, remind_days, notes,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        id,
        item.name,
        item.relationship,
        item.is_anniversary || 0,
        item.calendar_type || 'solar',
        item.month,
        item.day,
        item.birth_year || null,
        item.is_leap_month || 0,
        item.repeat_yearly !== undefined ? item.repeat_yearly : 1,
        JSON.stringify(item.remind_days || [7, 1, 0]),
        item.notes || '',
        now,
        now,
      ]
    );
    return { success, id };
  });

  handle('family:update', async (id: string, updates: any) => {
    const now = new Date().toISOString();
    const fields = [
      'name', 'relationship', 'is_anniversary', 'calendar_type', 'month', 'day',
      'birth_year', 'is_leap_month', 'repeat_yearly', 'remind_days', 'notes'
    ];
    const sets: string[] = ['updated_at = ?'];
    const params: any[] = [now];

    for (const key of fields) {
      if (updates[key] !== undefined) {
        sets.push(`${key} = ?`);
        if (key === 'remind_days') {
          params.push(JSON.stringify(updates[key]));
        } else {
          params.push(updates[key]);
        }
      }
    }
    params.push(id);
    const success = db.run(`UPDATE family_members SET ${sets.join(', ')} WHERE id = ?;`, params);
    return { success };
  });

  handle('family:delete', async (id: string) => {
    const success = db.run('DELETE FROM family_members WHERE id = ?;', [id]);
    return { success };
  });

  // ================= AI CONSOLE (AI 控制台) =================
  handle('ai:getAll', async () => {
    const now = new Date();
    const rows = db.query<any>('SELECT * FROM ai_providers ORDER BY is_pinned DESC, sort_order ASC, created_at ASC;');
    const changed: [string, any[]][] = [];
    const providers = rows.map(row => {
      const quota = currentQuota(row, now);
      if (Object.entries(quota).some(([key, value]) => row[key] !== value)) {
        changed.push([
          'UPDATE ai_providers SET used_5h = ?, reset_5h_at = ?, used_weekly = ?, reset_weekly_at = ?, updated_at = ? WHERE id = ?;',
          [quota.used_5h, quota.reset_5h_at, quota.used_weekly, quota.reset_weekly_at, now.toISOString(), row.id],
        ]);
        return { ...row, ...quota, updated_at: now.toISOString() };
      }
      return row;
    });
    db.runBatch(changed);
    return providers;
  });

  handle('ai:create', async (item: any) => {
    const now = new Date().toISOString();
    const id = item.id || `ai_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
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
        item.name,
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
        item.is_pinned || 0,
        item.sort_order || 0,
        now,
        now,
      ]
    );

    return { success, id };
  });

  handle('ai:update', async (id: string, updates: any) => {
    const now = new Date().toISOString();
    const [provider] = db.query('SELECT * FROM ai_providers WHERE id = ?;', [id]);
    if (!provider) return { success: false, message: '服务商不存在' };
    const quota = currentQuota(provider, new Date(now));
    const newDay = updates.reset_weekly_day ?? provider.reset_weekly_day;
    const valuesToSave = { ...quota, ...updates };
    if (newDay !== provider.reset_weekly_day) {
      valuesToSave.reset_weekly_at = getNextWeeklyReset(newDay, new Date(now));
    }
    const fields = [
      'name', 'provider_type', 'icon', 'color', 'website_url', 'model_name',
      'window_5h_hours', 'limit_5h', 'used_5h', 'reset_5h_at',
      'limit_weekly', 'used_weekly', 'reset_weekly_day', 'reset_weekly_at',
      'notes', 'is_pinned', 'sort_order'
    ];

    const setClauses: string[] = [];
    const values: any[] = [];

    for (const key of fields) {
      if (valuesToSave[key] !== undefined) {
        setClauses.push(`${key} = ?`);
        values.push(valuesToSave[key]);
      }
    }

    if (setClauses.length === 0) return { success: true };

    setClauses.push('updated_at = ?');
    values.push(now);
    values.push(id);

    const success = db.run(
      `UPDATE ai_providers SET ${setClauses.join(', ')} WHERE id = ?;`,
      values
    );

    return { success };
  });

  handle('ai:delete', async (id: string) => {
    const success = db.run('DELETE FROM ai_providers WHERE id = ?;', [id]);
    return { success };
  });

  handle('ai:recordUsage', async (id: string, count: number = 1, applyWeekly: boolean = true) => {
    if (!Number.isSafeInteger(count) || count <= 0) return { success: false, message: '使用次数须为正整数' };
    const now = new Date();
    const rows = db.query<any>('SELECT * FROM ai_providers WHERE id = ?;', [id]);
    if (rows.length === 0) return { success: false, message: '服务商不存在' };

    const p = rows[0];
    const quota = currentQuota(p, now);
    const newUsed5h = Math.min((quota.used_5h || 0) + count, p.limit_5h || 9999);
    const newUsedWeekly = (quota.used_weekly || 0) + (applyWeekly ? count : 0);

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
      [now, id]
    );
    return { success };
  });

  handle('ai:start5hCountdown', async (id: string, customHours?: number, setFull: boolean = false) => {
    const now = new Date();
    const rows = db.query<any>('SELECT * FROM ai_providers WHERE id = ?;', [id]);
    if (rows.length === 0) return { success: false };

    const p = rows[0];
    const windowHours = customHours !== undefined ? customHours : (p.window_5h_hours || 5);
    if (!Number.isFinite(windowHours) || windowHours <= 0 || windowHours > 8760) {
      return { success: false, message: '倒计时时长无效' };
    }
    const newReset5hAt = new Date(now.getTime() + windowHours * 3600 * 1000).toISOString();
    const newUsed5h = setFull ? (p.limit_5h || 40) : (currentQuota(p, now).used_5h || 0);

    const success = db.run(
      'UPDATE ai_providers SET used_5h = ?, reset_5h_at = ?, updated_at = ? WHERE id = ?;',
      [newUsed5h, newReset5hAt, now.toISOString(), id]
    );
    return { success, reset_5h_at: newReset5hAt, used_5h: newUsed5h };
  });

  handle('ai:resetWeekly', async (id: string) => {
    const now = new Date().toISOString();
    const rows = db.query<any>('SELECT reset_weekly_day FROM ai_providers WHERE id = ?;', [id]);
    const day = rows.length > 0 ? rows[0].reset_weekly_day : 1;
    const nextWeekly = getNextWeeklyReset(day, new Date(now));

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

  handle('profile:update', async (profile: any) => {
    const now = new Date().toISOString();
    const success = db.run(
      `UPDATE user_profile SET
        avatar = ?, nickname = ?, profession = ?, bio = ?, contact = ?,
        links = ?, custom_fields = ?, updated_at = ?
      WHERE id = 'current_user';`,
      [
        profile.avatar || '👨‍💻',
        profile.nickname || '工作台主人',
        profile.profession || '',
        profile.bio || '',
        profile.contact || '',
        JSON.stringify(profile.links || []),
        JSON.stringify(profile.custom_fields || []),
        now,
      ]
    );
    return { success };
  });

  // ================= SETTINGS =================
  handle('settings:get', async () => {
    const rows = db.query('SELECT * FROM app_settings WHERE id = ?;', ['settings']);
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      ...r,
      minimize_to_tray: Boolean(r.minimize_to_tray),
      close_to_tray: Boolean(r.close_to_tray),
      launch_at_startup: Boolean(r.launch_at_startup),
      notify_system: Boolean(r.notify_system),
      has_cleared_demo_data: Boolean(r.has_cleared_demo_data),
      auto_backup: Boolean(r.auto_backup),
      notify_lead_days: r.notify_lead_days ? JSON.parse(r.notify_lead_days) : [7, 3, 1, 0],
      data_directory: db.getDataDir(),
      db_file_path: db.getDbPath(),
    };
  });

  handle('settings:update', async (settings: any) => {
    const now = new Date().toISOString();
    const fields = [
      'theme', 'font_size', 'accent_color', 'default_page',
      'minimize_to_tray', 'close_to_tray', 'launch_at_startup',
      'notify_system', 'notify_lead_days', 'auto_backup', 'backup_retention_days'
    ];
    const sets: string[] = ['updated_at = ?'];
    const params: any[] = [now];

    for (const key of fields) {
      if (settings[key] !== undefined) {
        sets.push(`${key} = ?`);
        if (key === 'notify_lead_days') {
          params.push(JSON.stringify(settings[key]));
        } else if (typeof settings[key] === 'boolean') {
          params.push(settings[key] ? 1 : 0);
        } else {
          params.push(settings[key]);
        }
      }
    }
    params.push('settings');
    const success = db.run(`UPDATE app_settings SET ${sets.join(', ')} WHERE id = ?;`, params, true);
    setTimeout(onSettingsChange, 0);
    return { success };
  });

  handle('settings:clearDemoData', async () => {
    return db.clearDemoData();
  });

  handle('settings:resetAll', async () => {
    return db.resetAllData();
  });

  // ================= GLOBAL SEARCH =================
  handle('search:global', async (query: string) => {
    if (!query || query.trim() === '') return [];
    const term = `%${query.trim()}%`;
    const results: any[] = [];

    // Search tasks
    const tasks = db.query(
      `SELECT id, title, description, category, tags, plan_date, status
       FROM tasks
       WHERE is_deleted = 0 AND (title LIKE ? OR description LIKE ? OR tags LIKE ?)
       LIMIT 15;`,
      [term, term, term]
    );
    for (const t of tasks) {
      results.push({
        id: t.id,
        type: 'task',
        title: t.title,
        subtitle: `任务 · ${t.category} (${t.status === 'completed' ? '已完成' : '待办'})`,
        content: t.description || '',
        date: t.plan_date,
        targetPage: 'tasks',
      });
    }

    // Search notes
    const notes = db.query(
      `SELECT id, title, content, category, updated_at
       FROM notes
       WHERE is_deleted = 0 AND (title LIKE ? OR content LIKE ? OR tags LIKE ?)
       LIMIT 15;`,
      [term, term, term]
    );
    for (const n of notes) {
      results.push({
        id: n.id,
        type: 'note',
        title: n.title || '无标题备忘',
        subtitle: `随手记 · ${n.category}`,
        content: n.content,
        date: n.updated_at ? n.updated_at.slice(0, 10) : undefined,
        targetPage: 'notes',
      });
    }

    // Search family
    const family = db.query(
      `SELECT id, name, relationship, is_anniversary, notes
       FROM family_members
       WHERE name LIKE ? OR relationship LIKE ? OR notes LIKE ?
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
      `SELECT id, name, model_name, notes, website_url
       FROM ai_providers
       WHERE name LIKE ? OR model_name LIKE ? OR notes LIKE ?
       LIMIT 10;`,
      [term, term, term]
    );
    for (const a of aiList) {
      results.push({
        id: a.id,
        type: 'ai',
        title: a.name,
        subtitle: `AI 控制台 · ${a.model_name || '大模型供应商'}`,
        content: a.notes || (a.website_url ? `官网: ${a.website_url}` : ''),
        targetPage: 'ai-console',
      });
    }

    return results;
  });

  // ================= BACKUP & RESTORE =================
  handle('backup:exportDialog', async () => {
    const today = formatDateYMD(new Date());
    const choice = await desktop.chooseExport(`workbench_backup_${today}.db`);
    if (!choice) return { success: false, message: '操作已取消' };
    return { ...db.exportBackup(choice.token), filePath: choice.path };
  });

  handle('backup:importDialog', async () => {
    const choice = await desktop.chooseImport();
    if (!choice) return { success: false, message: '操作已取消' };
    const res = db.restoreBackup(choice.token);
    if (res.success) setTimeout(onSettingsChange, 0);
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
