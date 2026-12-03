import initSqlJs, { Database as SqlJsDatabase, SqlJsStatic } from 'sql.js';
import { MIGRATIONS, DEMO_DATA_ID_PREFIX } from './schema';
import { mediaName, readWallpaperCrop } from '../appearance';
import { aiProviderNames } from '../ai-providers';
import { formatDateYMD } from '../lib/lunar';
import { checkRecordList, type RecordList } from '../recordLists';

type Statement = [sql: string, params?: any[]];

export interface DatabaseStorage {
  directory: string;
  databasePath: string;
  open(legacyDataDirectory?: string): { source: 'active' | 'legacy' | 'empty'; bytes?: Uint8Array };
  copyLegacyBackups(wallpaper: string | null): string | null;
  writeDatabase(bytes: Uint8Array): void;
  writeBackup(name: string, bytes: Uint8Array): void;
  backupModified(name: string): Date | null;
  pruneAutoBackups(cutoff: string): void;
  exportBackup(selection: string, bytes: Uint8Array): void;
  readImport(selection: string): Uint8Array;
  exportFull(selection: string, bytes: Uint8Array, media: string | null): void;
  stageFull(selection: string): {bytes: Uint8Array; media: string | null};
  installFull(): string | null;
  finishFull(committed: boolean): void;
  randomUUID(): string;
}

function validateDatabase(db: SqlJsDatabase, sqlite: SqlJsStatic): Set<number> {
  const check = db.exec('PRAGMA quick_check;')[0]?.values;
  if (check?.length !== 1 || check[0][0] !== 'ok') {
    throw new Error('数据库完整性检查未通过');
  }

  const tables = new Set(db.exec("SELECT name FROM sqlite_master WHERE type = 'table';")[0]?.values.map(row => row[0]));
  const requiredTables = ['schema_migrations', 'tasks', 'code_logs', 'notes', 'family_members', 'user_profile', 'app_settings'];
  if (!requiredTables.every(table => tables.has(table))) {
    throw new Error('文件缺少工作台数据库所需的数据表');
  }

  const versions = new Set<number>();
  const migrations = db.exec('SELECT version, name FROM schema_migrations ORDER BY version;')[0]?.values ?? [];
  for (const [index, [version, name]] of migrations.entries()) {
    const expected = MIGRATIONS[index];
    if (!expected || version !== expected.version || name !== expected.name) {
      throw new Error('数据库版本与当前工作台不兼容');
    }
    versions.add(expected.version);
  }
  if (!versions.has(1) || (versions.has(2) && !tables.has('ai_providers')) ||
      (versions.has(3) && !tables.has('anniversary_reminders'))) {
    throw new Error('数据库迁移记录与数据表不匹配');
  }

  if (versions.has(4) && db.exec('PRAGMA foreign_key_check;')[0]?.values.length)
    throw new Error('账单所关联的账户缺失');
  const schema = new sqlite.Database();
  try {
    for (const migration of MIGRATIONS) {
      if (versions.has(migration.version)) schema.run(migration.sql);
    }
    const expectedTables = schema.exec("SELECT name FROM sqlite_master WHERE type = 'table';")[0].values;
    for (const [table] of expectedTables) {
      const expected = schema.exec(`PRAGMA table_info(${table});`)[0].values;
      const actual = new Map(db.exec(`PRAGMA table_info(${table});`)[0]?.values.map(row => [row[1], row]));
      if (expected.some(column => {
        const found = actual.get(column[1]);
        return !found || found[2] !== column[2] || found[5] !== column[5];
      })) {
        throw new Error(`工作台数据库表结构不匹配：${table}`);
      }
    }
  } finally {
    schema.close();
  }
  return versions;
}

function validateRestoredRecords(db: SqlJsDatabase) {
  const [wallpaper, crop] = db.exec("SELECT wallpaper, wallpaper_crop FROM app_settings WHERE id='settings'")[0]?.values[0] ?? [];
  if (crop && (!mediaName.test(String(wallpaper)) || !readWallpaperCrop(String(crop))))
    throw new Error('备份含无效的壁纸裁切设置');
  const collections: Record<string, RecordList[]> = {
    tasks: ['tags', 'subtasks'], notes: ['tags'], user_profile: ['links', 'custom_fields'],
    family_members: ['remind_days'], app_settings: ['notify_lead_days'],
  };
  for (const [table, fields] of Object.entries(collections)) {
    const rows = db.prepare(`SELECT id,${fields.join(',')} FROM ${table}`);
    try {
      while (rows.step()) {
        const [id, ...values] = rows.get();
        values.forEach((raw, i) => {
          if (raw == null || raw === '') return;
          try { checkRecordList(fields[i], JSON.parse(String(raw))); }
          catch { throw new Error(`备份中 ${table} 的 ${id} 含无效 ${fields[i]} 列表`); }
        });
      }
    } finally { rows.free(); }
  }
  if (db.exec(`SELECT id FROM family_members WHERE calendar_type NOT IN ('solar','lunar')
    OR month NOT BETWEEN 1 AND 12 OR day NOT BETWEEN 1 AND 31 OR typeof(month)!='integer' OR typeof(day)!='integer'
    OR (calendar_type='lunar' AND day>30) LIMIT 1`).length) throw new Error('备份含无效的生日或纪念日日期');
}

export class DatabaseManager {
  private db: SqlJsDatabase | null = null;
  private sqlite: SqlJsStatic | null = null;
  private initializing?: Promise<void>;
  private persisted?: Uint8Array;
  private prunedCutoff?: string;

  constructor(
    private readonly storage: DatabaseStorage,
    private readonly locateFile: (file: string) => string,
  ) {}

  public init(legacyDataDirectory?: string): Promise<void> {
    return this.initializing ??= this.initialize(legacyDataDirectory).catch(error => {
      this.initializing = undefined;
      throw error;
    });
  }

  private async initialize(legacyDataDirectory?: string): Promise<void> {
    this.sqlite = await initSqlJs({ locateFile: this.locateFile });
    const { source, bytes } = this.storage.open(legacyDataDirectory);
    // sql.js calls slice() on input; a Node Buffer would share writable pages with the rollback image.
    const original = bytes && new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const candidate = new this.sqlite.Database(original);
    try {
      const versions = original ? validateDatabase(candidate, this.sqlite) : new Set<number>();
      const needsMigration = versions.size < MIGRATIONS.length;
      if (original && needsMigration) this.snapshot('pre_upgrade', original);
      this.runMigrations(candidate, versions);
      this.db = candidate;
      const addedDefaults = this.ensureInitialData(!original);
      if (source === 'legacy') {
        const [{wallpaper}] = this.query("SELECT wallpaper FROM app_settings WHERE id='settings'");
        const copied = this.storage.copyLegacyBackups(mediaName.test(wallpaper) ? wallpaper : null);
        if (copied && copied !== wallpaper) candidate.run("UPDATE app_settings SET wallpaper=? WHERE id='settings'", [copied]);
      }
      if (source !== 'active' || needsMigration || addedDefaults) this.saveToDisk();
      else this.persisted = original;
    } catch (error) {
      this.db = null;
      candidate.close();
      throw error;
    }
  }

  public getDbPath(): string {
    return this.storage.databasePath;
  }

  public getDataDir(): string {
    return this.storage.directory;
  }

  public saveToDisk(): void {
    if (!this.db) throw new Error('数据库未初始化');
    this.persist(this.db.export());
  }

  private persist(bytes: Uint8Array): void {
    this.storage.writeDatabase(bytes);
    this.persisted = bytes;
  }

  private runMigrations(candidate: SqlJsDatabase, appliedVersions: Set<number>): void {
    for (const migration of MIGRATIONS) {
      if (!appliedVersions.has(migration.version)) {
        candidate.run(migration.sql);
        candidate.run(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?);',
          [migration.version, migration.name, new Date().toISOString()]
        );
      }
    }
  }

  private snapshot(kind: 'pre_upgrade' | 'pre_restore', bytes: Uint8Array): string {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `workbench_${kind}_${timestamp}_${this.storage.randomUUID().slice(0, 8)}.db`;
    this.storage.writeBackup(filename, bytes);
    return filename;
  }

  private ensureInitialData(fresh: boolean): boolean {
    const needsSettings = this.query('SELECT id FROM app_settings WHERE id = ?;', ['settings']).length === 0;
    const needsProfile = this.query('SELECT id FROM user_profile WHERE id = ?;', ['current_user']).length === 0;
    const now = new Date().toISOString();
    if (needsSettings) {
      this.run(
        `INSERT INTO app_settings (
          id, theme, font_size, accent_color, default_page,
          minimize_to_tray, close_to_tray, launch_at_startup,
          notify_system, notify_lead_days, auto_backup, backup_retention_days,
          last_backup_at, has_cleared_demo_data, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          'settings',
          'system',
          'medium',
          'blue',
          'dashboard',
          1,
          0,
          0,
          1,
          JSON.stringify([7, 3, 1, 0]),
          1,
          7,
          null,
          0,
          now,
        ]
      );

    }
    if (needsProfile) {
      this.run(
        `INSERT INTO user_profile (
          id, avatar, nickname, profession, bio, contact, links, custom_fields, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          'current_user',
          '👨‍💻',
          '工作台主人',
          '全栈工程师 / 独立开发者',
          '每天写代码、记录生活，享受从容专注的节奏。',
          'developer@example.com',
          JSON.stringify([
            { label: 'GitHub', url: 'https://github.com' },
            { label: '开发文档', url: 'https://developer.mozilla.org' },
          ]),
          JSON.stringify([
            { key: '当前主力设备', value: 'Windows 11 PC' },
            { key: '常用技术栈', value: 'React / TypeScript / Node / SQLite' },
          ]),
          now,
        ]
      );

    }
    if (fresh) this.seedDemoData();
    return needsSettings || needsProfile;
  }

  private seedDemoData(): void {
    if (!this.db) return;
    const now = new Date();
    const todayStr = formatDateYMD(now);
    this.runBatch([
      ["INSERT INTO finance_accounts (id,name,kind,icon,color,opening_cents) VALUES (?,?,?,?,?,?);",
        ['demo_wallet', '微信零钱', 'wechat', 'wallet', 'jade', 68000]],
      ["INSERT INTO finance_accounts (id,name,kind,icon,color,opening_cents) VALUES (?,?,?,?,?,?);",
        ['demo_bank', '招商银行储蓄卡', 'debit', 'bank', 'blue', 320000]],
      ["INSERT INTO finance_transactions VALUES (?,?,?,?,?,?,?,?,?);",
        ['demo_meal', 'expense', 'demo_wallet', null, 2850, todayStr, '餐饮', '街角面馆', '午餐']],
      ["INSERT INTO finance_transactions VALUES (?,?,?,?,?,?,?,?,?);",
        ['demo_income', 'income', 'demo_bank', null, 32000, todayStr, '兼职', '', '设计稿酬']],
      ["INSERT INTO finance_transactions VALUES (?,?,?,?,?,?,?,?,?);",
        ['demo_transfer', 'transfer', 'demo_bank', 'demo_wallet', 10000, todayStr, '', '', '零钱充值']],
    ]);
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yesterdayStr = formatDateYMD(yesterday);
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowStr = formatDateYMD(tomorrow);

    // 1. Demo Tasks
    const demoTasks = [
      {
        id: `${DEMO_DATA_ID_PREFIX}task_1`,
        title: '整理客户管理模块导出字段与时间格式',
        description: '响应业务需求，给导出数据补充更新时间及操作人员编号。',
        category: '代码',
        project: '销售管理系统',
        priority: 'high',
        status: 'completed',
        plan_date: todayStr,
        due_date: todayStr,
        completed_at: now.toISOString(),
        tags: JSON.stringify(['导出优化', '修复']),
        subtasks: JSON.stringify([
          { id: 'st1', title: '修改后端导出字段映射', completed: true },
          { id: 'st2', title: '前端页面补充导出按钮加载提示', completed: true },
          { id: 'st3', title: '测试包含特殊字符的客户姓名', completed: true },
        ]),
      },
      {
        id: `${DEMO_DATA_ID_PREFIX}task_2`,
        title: '编写本周系统上线检查清单与回滚预案',
        description: '包含数据库迁移校验、环境变量比对以及服务健康检查接口。',
        category: '工作',
        project: '销售管理系统',
        priority: 'urgent',
        status: 'in_progress',
        plan_date: todayStr,
        due_date: tomorrowStr,
        tags: JSON.stringify(['上线准备', '规范']),
        subtasks: JSON.stringify([
          { id: 'st4', title: '梳理新增配置项字典', completed: true },
          { id: 'st5', title: '模拟回滚脚本执行测试', completed: false },
        ]),
      },
      {
        id: `${DEMO_DATA_ID_PREFIX}task_3`,
        title: '【遗留待处理】审查第三方支付回调超时重试机制',
        description: '上周五线上偶发一次回调延时，需要补齐本地幂等重试日志。',
        category: '代码',
        project: '支付网关',
        priority: 'medium',
        status: 'todo',
        plan_date: yesterdayStr,
        due_date: yesterdayStr,
        tags: JSON.stringify(['支付', '稳定性']),
        subtasks: JSON.stringify([
          { id: 'st6', title: '排查 Nginx 超时日志', completed: false },
          { id: 'st7', title: '增加 Redis 幂等锁校验', completed: false },
        ]),
      },
      {
        id: `${DEMO_DATA_ID_PREFIX}task_4`,
        title: '挑选周末家庭聚餐餐厅并提前订座',
        description: '家人喜欢粤菜或轻食，优先选择停车方便的餐厅。',
        category: '生活',
        project: null,
        priority: 'medium',
        status: 'todo',
        plan_date: todayStr,
        due_date: tomorrowStr,
        tags: JSON.stringify(['家庭', '周末']),
        subtasks: JSON.stringify([]),
      },
    ];

    for (const t of demoTasks) {
      this.run(
        `INSERT INTO tasks (
          id, title, description, category, project, priority, status,
          plan_date, due_date, completed_at, is_archived, is_deleted,
          tags, subtasks, source_note_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, null, ?, ?);`,
        [
          t.id,
          t.title,
          t.description,
          t.category,
          t.project,
          t.priority,
          t.status,
          t.plan_date,
          t.due_date,
          t.completed_at || null,
          t.tags,
          t.subtasks,
          now.toISOString(),
          now.toISOString(),
        ]
      );
    }

    // 2. Demo Notes
    const demoNotes = [
      {
        id: `${DEMO_DATA_ID_PREFIX}note_1`,
        title: '📌 常用本地开发环境备忘',
        content: `### 常用指令与端口\n- 统一管理后台：\`http://localhost:8080\`\n- 本地 Redis：\`127.0.0.1:6379\`\n- 数据备份目录：\`D:\\Backup\\Database\`\n\n> 每天下班前执行一次 git status 检查未提交修改。`,
        category: '普通笔记',
        tags: JSON.stringify(['开发环境', '置顶', '备忘']),
        is_pinned: 1,
        note_type: 'text',
      },
      {
        id: `${DEMO_DATA_ID_PREFIX}note_2`,
        title: '💡 工作台新灵感：桌面效率小组件',
        content: '考虑后续支持按快捷键呼出迷你番茄钟，或者在侧边栏显示每日名言卡片。',
        category: '灵感',
        tags: JSON.stringify(['产品思考', '桌面工具']),
        is_pinned: 0,
        note_type: 'text',
      },
      {
        id: `${DEMO_DATA_ID_PREFIX}note_3`,
        title: '🛒 周末生活采购清单',
        content: '- [x] 优质咖啡豆 (中浅烘焙)\n- [ ] 滤水器替换滤芯\n- [ ] 绿植营养液与小喷壶\n- [ ] 坚果零食补仓',
        category: '购物清单',
        tags: JSON.stringify(['生活', '超市']),
        is_pinned: 0,
        note_type: 'checklist',
      },
    ];

    for (const n of demoNotes) {
      this.run(
        `INSERT INTO notes (
          id, title, content, category, tags, is_pinned, is_archived,
          is_deleted, note_type, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?);`,
        [
          n.id,
          n.title,
          n.content,
          n.category,
          n.tags,
          n.is_pinned,
          n.note_type,
          now.toISOString(),
          now.toISOString(),
        ]
      );
    }

    // 4. Demo Family & Anniversaries
    const demoFamily = [
      {
        id: `${DEMO_DATA_ID_PREFIX}family_1`,
        name: '母亲',
        relationship: '母亲',
        is_anniversary: 0,
        calendar_type: 'lunar',
        month: 11,
        day: 20,
        birth_year: 1968,
        is_leap_month: 0,
        repeat_yearly: 1,
        remind_days: JSON.stringify([7, 3, 1, 0]),
        notes: '喜欢养花和听轻音乐；考虑送一条保暖围巾或羊绒开衫。',
      },
      {
        id: `${DEMO_DATA_ID_PREFIX}family_2`,
        name: '结婚纪念日',
        relationship: '伴侣',
        is_anniversary: 1,
        calendar_type: 'solar',
        month: 11,
        day: 18,
        birth_year: 2020,
        is_leap_month: 0,
        repeat_yearly: 1,
        remind_days: JSON.stringify([7, 1, 0]),
        notes: '预定常去的露台餐厅，准备一束香槟玫瑰与手工贺卡。',
      },
      {
        id: `${DEMO_DATA_ID_PREFIX}family_3`,
        name: '父亲',
        relationship: '父亲',
        is_anniversary: 0,
        calendar_type: 'lunar',
        month: 5,
        day: 12,
        birth_year: null, // 年份未知，不显示年龄
        is_leap_month: 0,
        repeat_yearly: 1,
        remind_days: JSON.stringify([7, 1, 0]),
        notes: '喜欢品茶和书法；准备挑选一套优质紫砂杯或武夷岩茶。',
      },
    ];

    for (const f of demoFamily) {
      this.run(
        `INSERT INTO family_members (
          id, name, relationship, is_anniversary, calendar_type, month, day,
          birth_year, is_leap_month, repeat_yearly, remind_days, notes,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          f.id,
          f.name,
          f.relationship,
          f.is_anniversary,
          f.calendar_type,
          f.month,
          f.day,
          f.birth_year,
          f.is_leap_month,
          f.repeat_yearly,
          f.remind_days,
          f.notes,
          now.toISOString(),
          now.toISOString(),
        ]
      );
    }

    const nowStr = now.toISOString();
    const defaultAiProviders = [
      {
        id: `${DEMO_DATA_ID_PREFIX}ai_openai`,
        name: aiProviderNames.openai,
        provider_type: 'openai',
        icon: '🤖',
        color: 'emerald',
        website_url: 'https://chatgpt.com',
        model_name: 'o1 / o3-mini / GPT-4o',
        window_5h_hours: 5,
        limit_5h: 40,
        used_5h: 12,
        reset_5h_at: new Date(Date.now() + 3.2 * 3600 * 1000).toISOString(),
        limit_weekly: 250,
        used_weekly: 85,
        reset_weekly_day: 1,
        reset_weekly_at: null,
        notes: '',
        is_pinned: 1,
        sort_order: 1,
      },
      {
        id: `${DEMO_DATA_ID_PREFIX}ai_deepseek`,
        name: aiProviderNames.deepseek,
        provider_type: 'deepseek',
        icon: '🐋',
        color: 'blue',
        website_url: 'https://chat.deepseek.com',
        model_name: 'DeepSeek-R1 (推理) / V3',
        window_5h_hours: 5,
        limit_5h: 30,
        used_5h: 0,
        reset_5h_at: null,
        limit_weekly: 200,
        used_weekly: 42,
        reset_weekly_day: 1,
        reset_weekly_at: null,
        notes: '',
        is_pinned: 1,
        sort_order: 2,
      },
      {
        id: `${DEMO_DATA_ID_PREFIX}ai_gemini`,
        name: aiProviderNames.gemini,
        provider_type: 'gemini',
        icon: '✨',
        color: 'indigo',
        website_url: 'https://gemini.google.com',
        model_name: 'Gemini 2.0 Flash / 1.5 Pro',
        window_5h_hours: 5,
        limit_5h: 50,
        used_5h: 5,
        reset_5h_at: new Date(Date.now() + 4.5 * 3600 * 1000).toISOString(),
        limit_weekly: 350,
        used_weekly: 110,
        reset_weekly_day: 1,
        reset_weekly_at: null,
        notes: '',
        is_pinned: 1,
        sort_order: 3,
      },
      {
        id: `${DEMO_DATA_ID_PREFIX}ai_claude`,
        name: aiProviderNames.claude,
        provider_type: 'claude',
        icon: '🧡',
        color: 'amber',
        website_url: 'https://claude.ai',
        model_name: 'Claude 3.5 Sonnet',
        window_5h_hours: 5,
        limit_5h: 45,
        used_5h: 0,
        reset_5h_at: null,
        limit_weekly: 300,
        used_weekly: 65,
        reset_weekly_day: 1,
        reset_weekly_at: null,
        notes: '',
        is_pinned: 0,
        sort_order: 4,
      },
    ];

    for (const p of defaultAiProviders) {
      this.run(
        `INSERT INTO ai_providers (
          id, name, provider_type, icon, color, website_url, model_name,
          window_5h_hours, limit_5h, used_5h, reset_5h_at,
          limit_weekly, used_weekly, reset_weekly_day, reset_weekly_at,
          notes, is_pinned, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          p.id, p.name, p.provider_type, p.icon, p.color, p.website_url, p.model_name,
          p.window_5h_hours, p.limit_5h, p.used_5h, p.reset_5h_at,
          p.limit_weekly, p.used_weekly, p.reset_weekly_day, p.reset_weekly_at,
          p.notes, p.is_pinned, p.sort_order, nowStr, nowStr,
        ]
      );
    }
  }

  public clearDemoData(): { success: boolean; message: string } {
    return this.clearRecords(true);
  }

  public query<T = any>(sql: string, params: any[] = []): T[] {
    if (!this.db) throw new Error('数据库未初始化');
    const statement = this.db.prepare(sql, params);
    try {
      const rows: T[] = [];
      while (statement.step()) rows.push(statement.getAsObject() as T);
      return rows;
    } finally {
      statement.free();
    }
  }

  // sql.js keeps a live copy in memory. Restore that copy if persisting the change fails.
  private change(operation: (db: SqlJsDatabase) => void): void {
    if (!this.db || !this.sqlite) throw new Error('数据库未初始化');
    const active = this.db;
    if (!this.persisted) {
      operation(active);
      return;
    }

    try {
      operation(active);
      this.saveToDisk();
    } catch (error) {
      this.db = new this.sqlite.Database(this.persisted);
      active.close();
      throw error;
    }
  }

  public run(sql: string, params: any[] = [], requireRow = false): boolean {
    this.change(db => {
      db.run(sql, params);
      if (requireRow && db.getRowsModified() === 0) {
        throw new Error('记录已不存在，请刷新后重试');
      }
    });
    return true;
  }

  public runBatch(statements: Statement[]): void {
    if (statements.length === 0) return;
    this.change(db => {
      for (const [sql, params = []] of statements) db.run(sql, params);
    });
  }

  public checkDailyAutoBackup(now = new Date()): boolean {
    const [settings] = this.query(
      "SELECT auto_backup, last_backup_at, backup_retention_days FROM app_settings WHERE id = 'settings';"
    );
    if (!settings?.auto_backup || !this.db) return false;

    const today = formatDateYMD(now);
    const name = `workbench_auto_backup_${today}.db`;
    const lastBackup = settings.last_backup_at ? new Date(settings.last_backup_at) : null;
    const modified = this.storage.backupModified(name);
    const retention = Math.max(1, Number(settings.backup_retention_days) || 7);
    const cutoff = formatDateYMD(new Date(now.getFullYear(), now.getMonth(), now.getDate() - retention + 1));
    if (!modified) this.storage.writeBackup(name, this.persisted!);
    if (this.prunedCutoff !== cutoff) {
      this.storage.pruneAutoBackups(cutoff);
      this.prunedCutoff = cutoff;
    }
    if (lastBackup && formatDateYMD(lastBackup) === today && modified) return false;

    const timestamp = modified ?? now;
    this.run(
      "UPDATE app_settings SET last_backup_at = ? WHERE id = 'settings';",
      [(formatDateYMD(timestamp) === today ? timestamp : now).toISOString()],
      true
    );

    return true;
  }

  public exportBackup(selection: string, full = false): { success: boolean; message?: string } {
    try {
      if (!this.persisted) throw new Error('数据库未初始化');
      if (full) {
        const [{wallpaper}]=this.query("SELECT wallpaper FROM app_settings WHERE id='settings'");
        this.storage.exportFull(selection,this.persisted,mediaName.test(wallpaper) ? wallpaper : null);
      } else this.storage.exportBackup(selection, this.persisted);
      return { success: true };
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : String(error) };
    }
  }

  public restoreBackup(selection: string, full = false): { success: boolean; message?: string } {
    const active = this.db;
    if (!active || !this.sqlite || !this.persisted) return { success: false, message: '数据库未初始化' };

    let candidate: SqlJsDatabase | undefined;
    let staged = false, committed = false;
    let message: string;
    try {
      const bundle = full ? this.storage.stageFull(selection) : null;
      staged = !!bundle;
      candidate = new this.sqlite.Database(bundle ? bundle.bytes : this.storage.readImport(selection));
      const versions = validateDatabase(candidate, this.sqlite);
      this.runMigrations(candidate, versions);
      validateRestoredRecords(candidate);
      if (!candidate.exec("SELECT id FROM app_settings WHERE id = 'settings';").length ||
          !candidate.exec("SELECT id FROM user_profile WHERE id = 'current_user';").length) {
        throw new Error('备份缺少工作台设置或个人资料');
      }

      if (bundle) {
        const wallpaper = String(candidate.exec("SELECT wallpaper FROM app_settings WHERE id='settings'")[0].values[0][0]);
        if ((mediaName.test(wallpaper) ? wallpaper : null) !== bundle.media) throw new Error('备份数据库与壁纸清单不一致');
        const name = this.storage.installFull();
        if (name && name !== wallpaper) candidate.run("UPDATE app_settings SET wallpaper=? WHERE id='settings'",[name]);
      }
      const snapshot = this.snapshot('pre_restore', this.persisted);
      this.persist(candidate.export());
      this.prunedCutoff = undefined;
      committed = true;
      this.db = candidate;
      candidate = undefined;
      active.close();
      message = `已恢复备份。恢复前的数据已保存为 ${snapshot}`;
    } catch (error) {
      message = `恢复失败：${error instanceof Error ? error.message : String(error)}`;
    }
    candidate?.close();
    if (staged) {
      try { this.storage.finishFull(committed); }
      catch (error) { message += `。恢复暂存清理失败：${error instanceof Error ? error.message : String(error)}`; }
    }
    return { success: committed, message };
  }

  public resetAllData(): { success: boolean; message: string } {
    return this.clearRecords(false);
  }

  private clearRecords(demoOnly: boolean): { success: boolean; message: string } {
    const tables = ['tasks', 'code_logs', 'notes', 'family_members', 'ai_providers', 'finance_transactions'];
    const where = demoOnly ? ' WHERE substr(id, 1, ?) = ?' : '';
    const params = demoOnly ? [DEMO_DATA_ID_PREFIX.length, DEMO_DATA_ID_PREFIX] : [];
    // Keep the wallet of any user-created transaction that originally used a demo account.
    const ledgerCleanup: Statement[] = demoOnly ? [
      ["UPDATE finance_accounts SET id='kept_' || id WHERE substr(id,1,?)=? AND id IN (SELECT account_id FROM finance_transactions UNION SELECT to_account_id FROM finance_transactions);", params],
      ...['account_id', 'to_account_id'].map<Statement>(field => [
        `UPDATE finance_transactions SET ${field}='kept_' || ${field} WHERE substr(${field},1,?)=?;`, params,
      ]),
    ] : [['DELETE FROM finance_budgets;'], ['DELETE FROM finance_categories;']];
    try {
      this.runBatch([
        ...tables.map<Statement>(table => [`DELETE FROM ${table}${where};`, params]),
        ...ledgerCleanup,
        [`DELETE FROM finance_accounts${where};`, params],
        ['DELETE FROM anniversary_reminders WHERE member_id NOT IN (SELECT id FROM family_members);'],
        ["UPDATE app_settings SET has_cleared_demo_data = 1, updated_at = ? WHERE id = 'settings';", [new Date().toISOString()]],
      ]);
      return { success: true, message: demoOnly ? '已清除演示数据' : '已清空工作台记录' };
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : String(error) };
    }
  }
}
