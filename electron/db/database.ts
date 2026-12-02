import { randomUUID } from 'crypto';
import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import { DatabaseManager as WorkbenchDatabase, DatabaseStorage } from '../../core/db/database';

function writeAtomic(target: string, bytes: Uint8Array): void {
  const temporary = `${target}.tmp-${randomUUID()}`;
  const descriptor = fs.openSync(temporary, 'wx');
  try {
    try {
      fs.writeFileSync(descriptor, bytes);
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(temporary, target);
  } catch (error) {
    try {
      fs.rmSync(temporary, { force: true });
    } catch (cleanupError) {
      console.error('无法移除数据库临时文件:', cleanupError);
    }
    throw error;
  }
}

class NodeStorage implements DatabaseStorage {
  readonly databasePath: string;
  private readonly backupDirectory: string;
  private legacyDirectory?: string;

  constructor(readonly directory: string) {
    this.databasePath = path.join(directory, 'workbench.db');
    this.backupDirectory = path.join(directory, 'backups');
  }

  open(legacyDataDirectory?: string): ReturnType<DatabaseStorage['open']> {
    fs.mkdirSync(this.backupDirectory, { recursive: true });
    this.legacyDirectory = legacyDataDirectory;
    if (fs.existsSync(this.databasePath)) {
      return { source: 'active', bytes: fs.readFileSync(this.databasePath) };
    }
    if (legacyDataDirectory) {
      const legacy = path.join(legacyDataDirectory, 'workbench.db');
      if (fs.existsSync(legacy)) return { source: 'legacy', bytes: fs.readFileSync(legacy) };
    }
    return { source: 'empty' };
  }

  copyLegacyBackups() {
    if (!this.legacyDirectory) return;
    const source = path.join(this.legacyDirectory, 'backups');
    if (!fs.existsSync(source)) return;
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.(db|sqlite)$/i.test(entry.name)) continue;
      const target = path.join(this.backupDirectory, entry.name);
      if (!fs.existsSync(target)) writeAtomic(target, fs.readFileSync(path.join(source, entry.name)));
    }
  }

  writeDatabase(bytes: Uint8Array) {
    writeAtomic(this.databasePath, bytes);
  }

  writeBackup(name: string, bytes: Uint8Array) {
    writeAtomic(path.join(this.backupDirectory, name), bytes);
  }

  backupModified(name: string) {
    const target = path.join(this.backupDirectory, name);
    return fs.existsSync(target) ? fs.statSync(target).mtime : null;
  }

  pruneAutoBackups(cutoff: string) {
    for (const entry of fs.readdirSync(this.backupDirectory, { withFileTypes: true })) {
      const match = /^workbench_auto_backup_(\d{4}-\d{2}-\d{2})\.db$/.exec(entry.name);
      if (entry.isFile() && match && match[1] < cutoff) {
        fs.unlinkSync(path.join(this.backupDirectory, entry.name));
      }
    }
  }

  exportBackup(target: string, bytes: Uint8Array) {
    if (path.relative(target, this.databasePath) === '') {
      throw new Error('请选择与正在使用的数据库不同的备份路径');
    }
    writeAtomic(target, bytes);
  }

  readImport(source: string) {
    return fs.readFileSync(source);
  }

  randomUUID() {
    return randomUUID();
  }
}

export class DatabaseManager extends WorkbenchDatabase {
  private static instance: DatabaseManager;

  constructor() {
    const directory = app?.getPath?.('userData') || process.env.USER_DATA_PATH ||
      path.join(process.cwd(), '.workbench_data');
    super(new NodeStorage(directory), file => require.resolve(`sql.js/dist/${file}`));
  }

  static getInstance() {
    return DatabaseManager.instance ??= new DatabaseManager();
  }
}
