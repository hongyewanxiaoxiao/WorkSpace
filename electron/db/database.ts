import { randomUUID } from 'crypto';
import { app } from 'electron';
import fs from 'fs';
import os from 'os';
import {spawnSync} from 'child_process';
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

function archiveHelper(args: string[]): string {
  const executable = app?.isPackaged
    ? path.join(process.resourcesPath,'app.asar.unpacked','dist-electron','workbench-backup.exe')
    : path.resolve(__dirname,'../../workbench-backup.exe');
  const result = spawnSync(executable,args,{encoding:'utf8',windowsHide:true});
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || '完整备份操作失败');
  return result.stdout;
}
function cleanStage(stage: string) {
  for (const name of ['workbench.db','manifest.json','wallpaper']) fs.rmSync(path.join(stage,name),{force:true});
  fs.rmdirSync(stage);
}
class NodeStorage implements DatabaseStorage {
  readonly databasePath: string;
  private readonly backupDirectory: string;
  private legacyDirectory?: string;
  private archiveStage?: string;
  private installed?: {name:string;created:boolean} | null;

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

  copyLegacyBackups(wallpaper: string | null) {
    if (!this.legacyDirectory) return null;
    const source = path.join(this.legacyDirectory, 'backups');
    if (fs.existsSync(source) && fs.lstatSync(source).isDirectory()) {
      for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
        if (!entry.isFile() || !/\.(db|sqlite)$/i.test(entry.name)) continue;
        const target = path.join(this.backupDirectory, entry.name);
        if (!fs.existsSync(target)) writeAtomic(target, fs.readFileSync(path.join(source, entry.name)));
      }
    }
    return wallpaper ? archiveHelper(['legacy-media', this.legacyDirectory, this.directory, wallpaper]).trim() || null : null;
  }

  writeDatabase(bytes: Uint8Array) {
    writeAtomic(this.databasePath, bytes);
  }

  writeBackup(name: string, bytes: Uint8Array) {
    writeAtomic(path.join(this.backupDirectory, name), bytes);
  }

  backupModified(name: string) {
    const file = fs.lstatSync(path.join(this.backupDirectory, name), {throwIfNoEntry: false});
    if (file && !file.isFile()) throw new Error('自动备份路径已被其他类型的文件占用');
    return file?.mtime ?? null;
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

  exportFull(target:string,bytes:Uint8Array,media:string|null) {
    const stage=fs.mkdtempSync(path.join(os.tmpdir(),'workbench-archive-'));
    try {
      const database=path.join(stage,'workbench.db');
      fs.writeFileSync(database,bytes);
      archiveHelper(['write',target,database,this.directory,media ?? '']);
    } finally { cleanStage(stage); }
  }

  stageFull(source:string) {
    if (this.archiveStage) throw new Error('已有备份正在恢复');
    const stage=fs.mkdtempSync(path.join(os.tmpdir(),'workbench-archive-'));
    try {
      const {media}=JSON.parse(archiveHelper(['read',source,stage])) as {media:string|null};
      const bytes=fs.readFileSync(path.join(stage,'workbench.db'));
      this.archiveStage=stage;
      return {bytes,media};
    } catch(error) {cleanStage(stage);throw error;}
  }

  installFull() {
    if (!this.archiveStage) throw new Error('没有待恢复的备份');
    this.installed=JSON.parse(archiveHelper(['install',this.archiveStage,this.directory]));
    return this.installed?.name ?? null;
  }

  finishFull(committed:boolean) {
    if (!this.archiveStage) return;
    const stage = this.archiveStage, media = this.installed;
    this.archiveStage = undefined;
    this.installed = null;
    try {
      if (!committed && media?.created) fs.rmSync(path.join(this.directory,'backgrounds',media.name), {force:true});
    } finally { cleanStage(stage); }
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
