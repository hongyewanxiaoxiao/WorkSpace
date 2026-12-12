import initSqlJs, { Database as SqlJsDatabase, SqlJsStatic } from 'sql.js';
import { DEMO_CLEANUP_STATEMENTS, MIGRATIONS } from './schema';
import { checkAppearance, mediaName, readWallpaperCrop } from '../appearance';
import { formatDateYMD } from '../lib/lunar';
import { validateLedgerBackup } from '../ledger';
import { checkQuotaInput } from '../ai-providers';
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
  function* records(sql: string) {
    const statement = db.prepare(sql);
    try { while (statement.step()) yield statement.get(); }
    finally { statement.free(); }
  }

  const row = db.exec("SELECT * FROM app_settings WHERE id='settings'")[0];
  if (!row || !db.exec("SELECT 1 FROM user_profile WHERE id='current_user'").length)
    throw new Error('备份缺少工作台设置或个人资料');
  const settings = Object.fromEntries(row.columns.map((key, i) => [key, row.values[0][i]]));
  const wallpaper = String(settings.wallpaper), crop = readWallpaperCrop(String(settings.wallpaper_crop));
  if (settings.wallpaper_crop && (!mediaName.test(wallpaper) || !crop))
    throw new Error('备份含无效的壁纸裁切设置');
  checkAppearance({ ...settings, wallpaper_crop: crop });
  const collections: Record<string, RecordList[]> = {
    tasks: ['tags', 'subtasks'], notes: ['tags'], user_profile: ['links', 'custom_fields'],
    family_members: ['remind_days'], app_settings: ['notify_lead_days'],
  };
  for (const [table, fields] of Object.entries(collections)) {
    for (const [id, ...values] of records(`SELECT id,${fields.join(',')} FROM ${table}`)) {
      values.forEach((raw, i) => {
        if (raw == null || raw === '') return;
        try { checkRecordList(fields[i], JSON.parse(String(raw))); }
        catch { throw new Error(`备份中 ${table} 的 ${id} 含无效 ${fields[i]} 列表`); }
      });
    }
  }
  if (db.exec(`SELECT id FROM family_members WHERE calendar_type IS NULL OR calendar_type NOT IN ('solar','lunar')
    OR typeof(month)!='integer' OR typeof(day)!='integer'
    OR month NOT BETWEEN 1 AND 12 OR day NOT BETWEEN 1 AND 31
    OR (calendar_type='lunar' AND day>30)
    OR (calendar_type='solar' AND ((month IN (4,6,9,11) AND day>30) OR (month=2 AND day>29)))
    OR (birth_year IS NOT NULL AND (typeof(birth_year)!='integer' OR birth_year NOT BETWEEN 1 AND 9999))
    LIMIT 1`).length) throw new Error('备份含无效的生日或纪念日日期');
  const quota = ['limit_5h','limit_weekly','used_5h','used_weekly','window_5h_hours','reset_weekly_day'];
  for (const values of records(`SELECT ${quota.join(',')} FROM ai_providers`))
    checkQuotaInput(Object.fromEntries(quota.map((key, i) => [key, values[i]])));
  validateLedgerBackup(records);
  return mediaName.test(wallpaper) ? wallpaper : null;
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
      const addedDefaults = this.ensureInitialData();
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

  private ensureInitialData(): boolean {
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
          1,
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
          '👤',
          '',
          '',
          '',
          '',
          '[]',
          '[]',
          now,
        ]
      );

    }
    return needsSettings || needsProfile;
  }

  public clearDemoData(): { success: boolean; message: string } {
    return this.clearRecords(true);
  }

  public query<T = any>(sql: string, params: any[] = []): T[] {
    if (!this.db) throw new Error('数据库未初始化');
    const statement = this.db.prepare(sql, params);
    try {
      if (!statement.step()) return [];
      // Read column names once across the WASM boundary and reuse the row shape.
      const columns = statement.getColumnNames();
      const row: Record<string, unknown> = Object.fromEntries(columns.map(name => [name, null]));
      const rows: T[] = [];
      do {
        const values = statement.get();
        for (let i = 0; i < columns.length; i++) row[columns[i]] = values[i];
        rows.push({ ...row } as T);
      } while (statement.step());
      return rows;
    } finally {
      statement.free();
    }
  }

  // Wrap mutations in an explicit SQLite transaction so statement failures roll back in-memory
  // without reloading WASM, and restore from the persisted image if writing to disk fails.
  private change(operation: (db: SqlJsDatabase) => boolean | void): void {
    if (!this.db || !this.sqlite) throw new Error('数据库未初始化');
    const active = this.db;
    let modified = true;
    active.run('BEGIN;');
    try {
      modified = operation(active) !== false;
      active.run('COMMIT;');
    } catch (error) {
      try {
        active.run('ROLLBACK;');
      } catch {
        if (this.persisted) {
          this.db = new this.sqlite.Database(this.persisted);
          active.close();
        }
      }
      throw error;
    }
    if (!this.persisted || !modified) return;
    try {
      this.saveToDisk();
    } catch (error) {
      this.db = new this.sqlite.Database(this.persisted);
      active.close();
      throw error;
    }
  }

  public run(sql: string, params: any[] = [], requireRow = false): boolean {
    const isDml = /^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);
    this.change(db => {
      db.run(sql, params);
      const changed = db.getRowsModified();
      if (requireRow && changed === 0) {
        throw new Error('记录已不存在，请刷新后重试');
      }
      return !isDml || changed > 0;
    });
    return true;
  }

  public runBatch(statements: Statement[]): void {
    if (statements.length === 0) return;
    const allDml = statements.every(([sql]) => /^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql));
    this.change(db => {
      const before = allDml ? Number(db.exec('SELECT total_changes();')[0]?.values[0][0] ?? 0) : 0;
      for (const [sql, params = []] of statements) db.run(sql, params);
      if (!allDml) return true;
      const after = Number(db.exec('SELECT total_changes();')[0]?.values[0][0] ?? 0);
      return after !== before;
    });
  }

  public checkDailyAutoBackup(now = new Date()): boolean {
    const [settings] = this.query(
      "SELECT auto_backup, last_backup_at, backup_retention_days FROM app_settings WHERE id = 'settings';"
    );
    if (!settings?.auto_backup || !this.db || !this.persisted) return false;

    checkAppearance(settings);
    const today = formatDateYMD(now);
    const name = `workbench_auto_backup_${today}.db`;
    const lastBackup = settings.last_backup_at ? new Date(settings.last_backup_at) : null;
    const modified = this.storage.backupModified(name);
    const cutoff = formatDateYMD(new Date(now.getFullYear(), now.getMonth(), now.getDate() - settings.backup_retention_days + 1));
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
      const wallpaper = validateRestoredRecords(candidate);
      if (bundle) {
        if (wallpaper !== bundle.media) throw new Error('备份数据库与壁纸清单不一致');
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
    const statements = demoOnly ? DEMO_CLEANUP_STATEMENTS : [
      'tasks', 'code_logs', 'notes', 'family_members', 'ai_providers', 'finance_transactions',
      'finance_budgets', 'finance_categories', 'finance_accounts', 'anniversary_reminders',
    ].map(table => `DELETE FROM ${table};`);
    try {
      this.runBatch([
        ...statements.map<Statement>(sql => [sql]),
        ["UPDATE app_settings SET has_cleared_demo_data = 1, updated_at = ? WHERE id = 'settings';", [new Date().toISOString()]],
      ]);
      return { success: true, message: demoOnly ? '已清除演示数据' : '已清空工作台记录' };
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : String(error) };
    }
  }
}
