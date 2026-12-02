export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const INITIAL_SCHEMA_VERSION = 1;

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_workbench_schema',
    sql: `
      -- Schema migrations table
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );

      -- Tasks table
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        category TEXT DEFAULT '工作',
        project TEXT,
        priority TEXT DEFAULT 'medium',
        status TEXT DEFAULT 'todo',
        plan_date TEXT,
        due_date TEXT,
        completed_at TEXT,
        is_archived INTEGER DEFAULT 0,
        is_deleted INTEGER DEFAULT 0,
        tags TEXT DEFAULT '[]',
        subtasks TEXT DEFAULT '[]',
        source_note_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, is_deleted, is_archived);
      CREATE INDEX IF NOT EXISTS idx_tasks_plan_date ON tasks(plan_date);
      CREATE INDEX IF NOT EXISTS idx_tasks_category ON tasks(category);

      -- Code logs table
      CREATE TABLE IF NOT EXISTS code_logs (
        id TEXT PRIMARY KEY,
        project TEXT NOT NULL,
        task_id TEXT,
        task_title TEXT,
        change_date TEXT NOT NULL,
        purpose TEXT NOT NULL,
        content TEXT NOT NULL,
        files TEXT DEFAULT '',
        verification TEXT DEFAULT '',
        follow_up TEXT,
        branch TEXT,
        commit_hash TEXT,
        code_snippet TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_codelog_date ON code_logs(change_date);
      CREATE INDEX IF NOT EXISTS idx_codelog_project ON code_logs(project);

      -- Notes (Scratchpad) table
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        title TEXT DEFAULT '',
        content TEXT NOT NULL,
        category TEXT DEFAULT '收件箱',
        tags TEXT DEFAULT '[]',
        is_pinned INTEGER DEFAULT 0,
        is_archived INTEGER DEFAULT 0,
        is_deleted INTEGER DEFAULT 0,
        note_type TEXT DEFAULT 'text',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_notes_pinned ON notes(is_pinned, is_deleted);
      CREATE INDEX IF NOT EXISTS idx_notes_category ON notes(category);

      -- Family and anniversaries table
      CREATE TABLE IF NOT EXISTS family_members (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        relationship TEXT NOT NULL,
        is_anniversary INTEGER DEFAULT 0,
        calendar_type TEXT DEFAULT 'solar',
        month INTEGER NOT NULL,
        day INTEGER NOT NULL,
        birth_year INTEGER,
        is_leap_month INTEGER DEFAULT 0,
        repeat_yearly INTEGER DEFAULT 1,
        remind_days TEXT DEFAULT '[7, 1, 0]',
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      -- User profile table
      CREATE TABLE IF NOT EXISTS user_profile (
        id TEXT PRIMARY KEY,
        avatar TEXT DEFAULT '👨‍💻',
        nickname TEXT DEFAULT '工作台主人',
        profession TEXT DEFAULT '全栈工程师 / 独立开发者',
        bio TEXT DEFAULT '专注创造有价值的软件，记录生活的每一天。',
        contact TEXT DEFAULT '',
        links TEXT DEFAULT '[]',
        custom_fields TEXT DEFAULT '[]',
        updated_at TEXT NOT NULL
      );

      -- App settings table
      CREATE TABLE IF NOT EXISTS app_settings (
        id TEXT PRIMARY KEY,
        theme TEXT DEFAULT 'light',
        font_size TEXT DEFAULT 'medium',
        accent_color TEXT DEFAULT 'blue',
        default_page TEXT DEFAULT 'dashboard',
        minimize_to_tray INTEGER DEFAULT 1,
        close_to_tray INTEGER DEFAULT 0,
        launch_at_startup INTEGER DEFAULT 0,
        notify_system INTEGER DEFAULT 1,
        notify_lead_days TEXT DEFAULT '[7, 3, 1, 0]',
        auto_backup INTEGER DEFAULT 1,
        backup_retention_days INTEGER DEFAULT 7,
        last_backup_at TEXT,
        has_cleared_demo_data INTEGER DEFAULT 0,
        updated_at TEXT NOT NULL
      );
    `
  },
  {
    version: 2,
    name: 'add_ai_console_and_providers',
    sql: `
      -- AI Console Providers table
      CREATE TABLE IF NOT EXISTS ai_providers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        provider_type TEXT DEFAULT 'custom',
        icon TEXT DEFAULT '🤖',
        color TEXT DEFAULT 'blue',
        website_url TEXT DEFAULT '',
        model_name TEXT DEFAULT '',
        
        -- 5小时额度相关
        window_5h_hours REAL DEFAULT 5,
        limit_5h INTEGER DEFAULT 45,
        used_5h INTEGER DEFAULT 0,
        reset_5h_at TEXT,
        
        -- 周额度相关
        limit_weekly INTEGER DEFAULT 300,
        used_weekly INTEGER DEFAULT 0,
        reset_weekly_day INTEGER DEFAULT 1,
        reset_weekly_at TEXT,
        
        -- 备注、排序与置顶
        notes TEXT DEFAULT '',
        is_pinned INTEGER DEFAULT 0,
        sort_order INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_ai_providers_pinned ON ai_providers(is_pinned, sort_order);
    `
  },
  {
    version: 3,
    name: 'remember_anniversary_reminders',
    sql: `
      CREATE TABLE IF NOT EXISTS anniversary_reminders (
        member_id TEXT NOT NULL,
        occurrence_date TEXT NOT NULL,
        lead_days INTEGER NOT NULL,
        PRIMARY KEY (member_id, occurrence_date, lead_days)
      );
    `
  }
];

export const DEMO_DATA_ID_PREFIX = 'demo_';
