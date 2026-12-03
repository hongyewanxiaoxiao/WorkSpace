export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const INITIAL_SCHEMA_VERSION = 1;

const demoId = "id GLOB 'demo_*'";

export const DEMO_CLEANUP_STATEMENTS = [
  ...['tasks', 'code_logs', 'family_members', 'ai_providers', 'finance_transactions']
    .map(table => `DELETE FROM ${table} WHERE ${demoId};`),
  `DELETE FROM notes WHERE ${demoId} AND NOT EXISTS (SELECT 1 FROM tasks WHERE source_note_id = notes.id);`,
  // Transactions entered by the user can still use an account that began as an example.
  `UPDATE finance_accounts SET id = 'kept_' || id WHERE ${demoId}
    AND id IN (SELECT account_id FROM finance_transactions UNION SELECT to_account_id FROM finance_transactions);`,
  ...['account_id', 'to_account_id'].map(field =>
    `UPDATE finance_transactions SET ${field} = 'kept_' || ${field} WHERE ${field} GLOB 'demo_*';`),
  `DELETE FROM finance_accounts WHERE ${demoId};`,
  'DELETE FROM anniversary_reminders WHERE member_id NOT IN (SELECT id FROM family_members);',
];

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
  },
  {
    version: 4,
    name: 'glass_workspace_and_ledger',
    sql: `
      ALTER TABLE app_settings ADD COLUMN startup_silent_to_tray INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE app_settings ADD COLUMN wallpaper TEXT NOT NULL DEFAULT 'lake';
      ALTER TABLE app_settings ADD COLUMN wallpaper_visibility INTEGER NOT NULL DEFAULT 82;
      ALTER TABLE app_settings ADD COLUMN wallpaper_blur INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE app_settings ADD COLUMN glass_opacity INTEGER NOT NULL DEFAULT 68;
      ALTER TABLE app_settings ADD COLUMN glass_blur INTEGER NOT NULL DEFAULT 18;
      ALTER TABLE app_settings ADD COLUMN smart_glass INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE app_settings ADD COLUMN wallpaper_accent INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE app_settings ADD COLUMN lightweight INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE app_settings ADD COLUMN finance_private INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE finance_accounts (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, icon TEXT NOT NULL,
        color TEXT NOT NULL, opening_cents INTEGER NOT NULL, limit_cents INTEGER NOT NULL DEFAULT 0,
        included INTEGER NOT NULL DEFAULT 1, archived INTEGER NOT NULL DEFAULT 0,
        last_four TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE finance_transactions (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('income','expense','transfer')),
        account_id TEXT NOT NULL REFERENCES finance_accounts(id),
        to_account_id TEXT REFERENCES finance_accounts(id),
        amount_cents INTEGER NOT NULL CHECK(typeof(amount_cents)='integer' AND amount_cents>0),
        day TEXT NOT NULL, category TEXT NOT NULL, merchant TEXT NOT NULL, note TEXT NOT NULL,
        CHECK((kind='transfer' AND to_account_id IS NOT NULL AND to_account_id<>account_id)
          OR (kind<>'transfer' AND to_account_id IS NULL))
      );
      CREATE INDEX finance_day ON finance_transactions(day);
      CREATE INDEX finance_source ON finance_transactions(account_id);
      CREATE INDEX finance_destination ON finance_transactions(to_account_id);
      CREATE TABLE finance_categories (kind TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(kind,name));
      CREATE TABLE finance_budgets (month TEXT PRIMARY KEY, amount_cents INTEGER NOT NULL CHECK(amount_cents>0));
    `
  },
  {
    version: 5,
    name: 'sidebar_preference',
    sql: "ALTER TABLE app_settings ADD COLUMN sidebar_mode TEXT NOT NULL DEFAULT 'auto' CHECK(sidebar_mode IN ('auto','expanded','compact'));"
  },
  {
    version: 6,
    name: 'wallpaper_crop',
    sql: "ALTER TABLE app_settings ADD COLUMN wallpaper_crop TEXT NOT NULL DEFAULT '';"
  },
  {
    version: 7,
    name: 'remove_preloaded_examples',
    sql: `
      ${DEMO_CLEANUP_STATEMENTS.join('\n')}
      UPDATE user_profile
        SET avatar = '👤', nickname = '', profession = '', bio = '', contact = '', links = '[]', custom_fields = '[]'
        WHERE id = 'current_user' AND avatar = '👨‍💻' AND nickname = '工作台主人'
          AND profession = '全栈工程师 / 独立开发者'
          AND bio = '每天写代码、记录生活，享受从容专注的节奏。' AND contact = 'developer@example.com'
          AND links = '[{"label":"GitHub","url":"https://github.com"},{"label":"开发文档","url":"https://developer.mozilla.org"}]'
          AND custom_fields = '[{"key":"当前主力设备","value":"Windows 11 PC"},{"key":"常用技术栈","value":"React / TypeScript / Node / SQLite"}]';
      UPDATE app_settings SET has_cleared_demo_data = 1 WHERE id = 'settings';
    `
  }
];
