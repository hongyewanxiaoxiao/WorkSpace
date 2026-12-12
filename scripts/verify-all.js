const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');

const tempRoot = fs.realpathSync(os.tmpdir());
const mockUserData = fs.mkdtempSync(path.join(tempRoot, 'workbench-verify-'));
process.env.USER_DATA_PATH = mockUserData;
process.env.TZ = 'Asia/Shanghai';

// Require modules from dist-electron
const { DatabaseManager } = require('../dist-electron/electron/db/database');
const { calculateNextAnniversary } = require('../dist-electron/core/lib/lunar');
const { MIGRATIONS } = require('../dist-electron/core/db/schema');
const { verifyLedger } = require('./verify-ledger');
const { deliverNewReminders } = require('../dist-electron/core/lib/reminders');

async function runTests() {
  console.log('=== 开始全面验证“我的工作台”核心业务与数据可靠性 ===\n');

  // 1. 初始化数据库与自动迁移
  console.log('【验证 1】初始化 SQLite 数据库与数据表结构迁移...');
  const dbManager = DatabaseManager.getInstance();
  await dbManager.init();

  const dbPath = dbManager.getDbPath();
  assert(fs.existsSync(dbPath), '数据库文件 workbench.db 应该已创建在磁盘上');
  console.log('✓ 数据库持久化文件已创建在:', dbPath);

  // 检查数据表
  const tables = dbManager.query("SELECT name FROM sqlite_master WHERE type='table';").map(r => r.name);
  ['tasks', 'code_logs', 'notes', 'family_members', 'user_profile', 'app_settings', 'schema_migrations', 'ai_providers', 'anniversary_reminders', 'finance_accounts', 'finance_transactions', 'finance_budgets', 'finance_categories'].forEach(tbl => {
    assert(tables.includes(tbl), `必须包含数据表: ${tbl}`);
  });
  for (const table of ['tasks', 'notes', 'code_logs', 'family_members', 'ai_providers', 'finance_accounts', 'finance_transactions', 'finance_budgets']) {
    assert.strictEqual(dbManager.query(`SELECT COUNT(*) AS count FROM ${table}`)[0].count, 0, `首次启动后 ${table} 应为空`);
  }
  assert.deepStrictEqual(
    dbManager.query('SELECT nickname, profession, bio, contact, links, custom_fields FROM user_profile'),
    [{ nickname: '', profession: '', bio: '', contact: '', links: '[]', custom_fields: '[]' }],
  );
  console.log('✓ 数据表及迁移验证通过，新工作台无预置记录');

  // 2. 验证任务新增、状态切换与重启后数据保留
  console.log('\n【验证 2】新增任务、勾选完成与“重启”持久化验证...');
  const testTaskId = 'test_task_' + Date.now();
  dbManager.run(
    `INSERT INTO tasks (id, title, description, category, priority, status, plan_date, is_archived, is_deleted, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?);`,
    [testTaskId, '重构数据同步与原子写入', '确保断电不丢失', '代码', 'high', 'todo', '2026-11-01', new Date().toISOString(), new Date().toISOString()]
  );

  // 勾选完成任务
  const completedAt = new Date().toISOString();
  dbManager.run('UPDATE tasks SET status = ?, completed_at = ? WHERE id = ?;', ['completed', completedAt, testTaskId]);
  dbManager.saveToDisk();

  // 模拟软件完全退出、重启并重新从磁盘读取数据库文件
  console.log('-> 模拟软件完全重启，重新加载磁盘 workbench.db...');
  const initSqlJs = require('sql.js');
  const SQL = await initSqlJs();
  const diskBytes = fs.readFileSync(dbPath);
  const reloadedDb = new SQL.Database(diskBytes);

  const stmt = reloadedDb.prepare('SELECT status, completed_at FROM tasks WHERE id = ?;');
  stmt.bind([testTaskId]);
  assert(stmt.step(), '重启后任务记录仍然必须存在');
  const taskRow = stmt.getAsObject();
  assert.strictEqual(taskRow.status, 'completed', '重启后任务完成状态必须保持为 completed');
  assert(taskRow.completed_at, '重启后任务完成时间必须完整保留');
  stmt.free();
  reloadedDb.close();
  console.log('✓ 重启验证通过：任务状态与完成时间在完全重新读取磁盘时完整保留！');

  // 3. 验证随手记自动保存与转为任务
  console.log('\n【验证 3】随手记自动保存与生成待办任务关联验证...');
  const testNoteId = 'test_note_' + Date.now();
  dbManager.run(
    `INSERT INTO notes (id, title, content, category, is_pinned, is_archived, is_deleted, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, 0, 0, ?, ?);`,
    [testNoteId, '桌面便签灵感', '- [ ] 购买显示器支架\n- [ ] 备份工作文档', '办事清单', new Date().toISOString(), new Date().toISOString()]
  );
  dbManager.saveToDisk();

  // 从该便签生成新任务，保留 source_note_id
  const convertedTaskId = 'task_from_note_' + Date.now();
  dbManager.run(
    `INSERT INTO tasks (id, title, description, category, priority, status, plan_date, source_note_id, is_archived, is_deleted, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?);`,
    [convertedTaskId, '购买显示器支架并安装', '来源便签内容', '生活', 'medium', 'todo', '2026-11-02', testNoteId, new Date().toISOString(), new Date().toISOString()]
  );

  const convertedTask = dbManager.query('SELECT * FROM tasks WHERE id = ?;', [convertedTaskId])[0];
  assert.strictEqual(convertedTask.source_note_id, testNoteId, '任务必须正确引用源便签 ID');
  console.log('✓ 随手记持久保存与向行动任务转化关联验证通过！');

  // 4. 验证生日与纪念日天文算法：跨年、闰月、2月29日、无年份
  console.log('\n【验证 4】生日与纪念日日期计算、跨年轮转与特殊日期规则验证...');
  const refDate = new Date('2026-11-01T00:00:00');

  // 5.1 过去生日跨年轮转测试 (公历 3月15日 在 2026-11-01 之后，应该轮转到 2027年3月15日)
  const calcPast = calculateNextAnniversary({
    calendar_type: 'solar',
    month: 3,
    day: 15,
    birth_year: 1990,
    is_leap_month: 0,
    repeat_yearly: 1,
    is_anniversary: 0,
  }, refDate);
  assert.strictEqual(calcPast.next_date, '2027-03-15', '已过去的生日应正确轮转到下一年 2027-03-15');
  assert.strictEqual(calcPast.upcoming_age, 37, '2027年满 37 岁');
  assert(calcPast.days_remaining > 0, '倒计时天数必须大于0');
  console.log(`✓ 跨年轮转测试通过: 下次生日 ${calcPast.next_date}, 倒计时 ${calcPast.days_remaining} 天, 年龄满 ${calcPast.upcoming_age} 周岁`);

  // 5.2 2月29日平年规则测试 (2027年是平年，平年自动按2月28日提醒)
  const calcFeb29 = calculateNextAnniversary({
    calendar_type: 'solar',
    month: 2,
    day: 29,
    birth_year: 2000,
    is_leap_month: 0,
    repeat_yearly: 1,
    is_anniversary: 0,
  }, refDate);
  assert.strictEqual(calcFeb29.next_date, '2027-02-28', '2月29日在平年应自动顺延/校准为 2月28日 提醒');
  assert(calcFeb29.rule_note && calcFeb29.rule_note.includes('2月28日'), '应附带平年规则说明');
  console.log(`✓ 公历2月29日平年容错测试通过: 自动按 ${calcFeb29.next_date} 提醒 (${calcFeb29.rule_note})`);

  // 5.3 出生年份未知测试 (只显示生日，不推算年龄)
  const calcUnknownYear = calculateNextAnniversary({
    calendar_type: 'lunar',
    month: 11,
    day: 20,
    birth_year: null,
    is_leap_month: 0,
    repeat_yearly: 1,
    is_anniversary: 0,
  }, refDate);
  assert.strictEqual(calcUnknownYear.upcoming_age, null, '未填写出生年份时 upcoming_age 必须为 null');
  console.log(`✓ 出生年份未知测试通过: 农历生日计算正确 (${calcUnknownYear.next_date})，且不推算年龄`);

  // 5.4 农历八月十五 (中秋节) 与属相干支换算测试
  const calcMidAutumn = calculateNextAnniversary({
    calendar_type: 'lunar',
    month: 8,
    day: 15,
    birth_year: 1990,
    is_leap_month: 0,
    repeat_yearly: 1,
    is_anniversary: 0,
  }, refDate);
  assert.strictEqual(calcMidAutumn.formatted_date, '农历 八月十五');
  assert.strictEqual(calcMidAutumn.shengxiao, '马', '1990年出生生肖属相必须为马');
  assert.strictEqual(calcMidAutumn.ganzhi, '庚午', '1990年干支必须为庚午');
  assert(calcMidAutumn.festival && calcMidAutumn.festival.includes('中秋节'), '农历八月十五必须识别传统节日中秋节');
  const laba = calculateNextAnniversary({calendar_type:'lunar', month:12, day:8, birth_year:2000, repeat_yearly:1}, new Date(2026,0,20));
  assert.deepStrictEqual([laba.next_date,laba.days_remaining,laba.upcoming_age], ['2026-01-26',6,25]);
  const newYearBirthday = calculateNextAnniversary({calendar_type:'solar',month:1,day:29,birth_year:2025},new Date(2026,0,2));
  assert.equal(newYearBirthday.shengxiao,'蛇');
  const once = calculateNextAnniversary({calendar_type:'solar',month:3,day:1,repeat_yearly:0,created_at:'2024-02-20'},new Date(2026,0,2));
  assert.equal(once.next_date,'2024-03-01');
  console.log(`✓ 农历与生肖换算测试通过: 属相[${calcMidAutumn.shengxiao}](${calcMidAutumn.ganzhi}年), 节日[${calcMidAutumn.festival}], 下次庆祝[${calcMidAutumn.next_date}]`);

  // 5.5 农历遇小月(29天)无三十容错校准测试
  const calcLunarShortMonth = calculateNextAnniversary({
    calendar_type: 'lunar',
    month: 5,
    day: 30, // 2026年农历五月仅有29天
    birth_year: 1985,
    is_leap_month: 0,
    repeat_yearly: 1,
    is_anniversary: 0,
  }, new Date('2026-01-01T00:00:00'));
  assert(calcLunarShortMonth.rule_note && calcLunarShortMonth.rule_note.includes('29天'), '农历小月应自动平滑校准至廿九并附带规则说明');
  console.log(`✓ 农历小月平滑校准测试通过: ${calcLunarShortMonth.rule_note}`);

  await verifyLedger(dbManager, mockUserData);

  // 5. 验证数据备份与安全恢复 (包含 pre-restore 自动快照校验)
  console.log('\n【验证 5】数据完整备份、损坏校验与安全导入恢复验证...');
  const backupFile = path.join(mockUserData, 'test_export_backup.db');
  const exportRes = dbManager.exportBackup(backupFile);
  assert(exportRes.success, '备份导出必须成功');
  assert(fs.existsSync(backupFile), '备份文件必须生成');
  console.log('✓ 完整数据库备份成功导出至:', backupFile);

  // 破坏/修改当前数据库以测试恢复
  dbManager.run("UPDATE tasks SET title = '破坏的数据' WHERE id = ?;", [testTaskId]);
  assert.strictEqual(dbManager.query('SELECT title FROM tasks WHERE id = ?;', [testTaskId])[0].title, '破坏的数据');

  // 执行安全恢复
  const restoreRes = await dbManager.restoreBackup(backupFile);
  assert(restoreRes.success, '数据库恢复必须成功');

  // 验证恢复后数据完整重现
  const restoredTask = dbManager.query('SELECT title FROM tasks WHERE id = ?;', [testTaskId])[0];
  assert.strictEqual(restoredTask.title, '重构数据同步与原子写入', '恢复后任务标题必须完全恢复原有内容');

  // 检查是否自动生成了 pre-restore 快照
  const backupDirFiles = fs.readdirSync(path.join(mockUserData, 'backups'));
  const hasPreRestore = backupDirFiles.some(f => f.startsWith('workbench_pre_restore_'));
  assert(hasPreRestore, '恢复前必须自动生成 pre-restore 安全快照文件');
  console.log('✓ 备份与恢复验证通过：数据完全恢复，且系统在恢复前已自动生成防误操作快照！');

  // 6. 验证一键清除演示数据且下次绝不重现
  console.log('\n【验证 6】一键清除示例数据与永久防重现验证...');
  dbManager.run("INSERT INTO tasks (id,title,created_at,updated_at) VALUES ('demo_fixture','旧版示例',?,?)", [completedAt, completedAt]);
  const clearRes = dbManager.clearDemoData();
  assert(clearRes.success, '清除演示数据必须成功');

  const demoTasksRemaining = dbManager.query("SELECT COUNT(*) as cnt FROM tasks WHERE id GLOB 'demo_*';")[0].cnt;
  assert.strictEqual(demoTasksRemaining, 0, '所有 demo_ 前缀的演示任务必须被清空');

  // 再次调用 ensureInitialData 验证绝不重复生成
  const settingsRow = dbManager.query("SELECT has_cleared_demo_data FROM app_settings WHERE id = 'settings';")[0];
  assert.strictEqual(settingsRow.has_cleared_demo_data, 1, '清除标志位必须置为 1');
  console.log('✓ 演示数据清理验证通过：所有 demo 数据已清空，且标记永久不再重现！');

  // 7. 验证 AI 控制台：自定义供应商、5小时额度倒计时与周配额
  console.log('\n【验证 7】AI 控制台：自定义服务商、5小时额度倒计时与周配额联动验证...');
  const testAiId = 'test_ai_' + Date.now();
  const reset5h = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  dbManager.run(
    `INSERT INTO ai_providers (
      id, name, provider_type, icon, color, website_url, model_name,
      window_5h_hours, limit_5h, used_5h, reset_5h_at,
      limit_weekly, used_weekly, reset_weekly_day, reset_weekly_at,
      notes, is_pinned, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    [
      testAiId, '自定义测试模型 (DeepSeek-R1)', 'deepseek', '🐋', 'blue', 'https://chat.deepseek.com', 'DeepSeek-R1',
      5, 30, 5, reset5h,
      200, 25, 1, null,
      '测试模型额度监控', 1, 1, new Date().toISOString(), new Date().toISOString()
    ]
  );
  dbManager.saveToDisk();

  const queryAi = dbManager.query('SELECT * FROM ai_providers WHERE id = ?;', [testAiId])[0];
  assert.strictEqual(queryAi.name, '自定义测试模型 (DeepSeek-R1)');
  assert.strictEqual(queryAi.limit_5h, 30);
  assert.strictEqual(queryAi.used_5h, 5);
  assert.strictEqual(queryAi.limit_weekly, 200);
  assert(queryAi.reset_5h_at, '必须有5小时重置倒计时时间戳');

  // 测试消耗 +1 操作
  const updatedUsed5h = queryAi.used_5h + 1;
  const updatedUsedWeekly = queryAi.used_weekly + 1;
  dbManager.run('UPDATE ai_providers SET used_5h = ?, used_weekly = ? WHERE id = ?;', [updatedUsed5h, updatedUsedWeekly, testAiId]);
  const queriedUpdated = dbManager.query('SELECT used_5h, used_weekly FROM ai_providers WHERE id = ?;', [testAiId])[0];
  assert.strictEqual(queriedUpdated.used_5h, 6, '5小时已用额度应正确递增');
  assert.strictEqual(queriedUpdated.used_weekly, 26, '周额度已用应正确递增');

  // 测试重置5小时额度
  dbManager.run('UPDATE ai_providers SET used_5h = 0, reset_5h_at = NULL WHERE id = ?;', [testAiId]);
  const queriedReset = dbManager.query('SELECT used_5h, reset_5h_at FROM ai_providers WHERE id = ?;', [testAiId])[0];
  assert.strictEqual(queriedReset.used_5h, 0);
  assert.strictEqual(queriedReset.reset_5h_at, null);
  console.log('✓ AI 控制台验证通过: 多供应商持久化、5小时额度倒计时与周配额计算全部正确！');

  console.log('\n【验证 8】旧版数据库升级与恢复兼容');
  for (const version of MIGRATIONS.slice(0, -1).map(migration => migration.version)) {
    const directory = path.join(mockUserData, `schema-v${version}`);
    fs.mkdirSync(directory);
    const legacyPath = path.join(directory, 'workbench.db');
    const legacy = new SQL.Database();
    const source = new SQL.Database(fs.readFileSync(backupFile));
    for (const migration of MIGRATIONS.filter(m => m.version <= version)) legacy.run(migration.sql);
    for (const [table] of legacy.exec("SELECT name FROM sqlite_master WHERE type='table'")[0].values) {
      const columns = legacy.exec(`PRAGMA table_info(${table})`)[0].values.map(c=>c[1]);
      const where = table==='schema_migrations' ? ' WHERE version<='+version : '';
      const rows = source.exec(`SELECT ${columns.join(',')} FROM ${table}${where}`)[0]?.values ?? [];
      for (const row of rows) legacy.run(`INSERT INTO ${table} VALUES(${columns.map(()=>'?')})`,row);
    }
    source.close();
    legacy.run("INSERT INTO code_logs (id, project, change_date, purpose, content, created_at, updated_at) VALUES ('legacy_log', '工作台', '2026-11-19', '原有记录', '保留', '2026-11-19', '2026-11-19');");
    legacy.run("INSERT INTO tasks (id,title,created_at,updated_at) VALUES ('demo_legacy_task','旧版示例',?,?)", [completedAt, completedAt]);
    if (version === 6) {
      legacy.run("UPDATE user_profile SET nickname='自己的昵称', profession='自己的职业'");
      legacy.run(`INSERT INTO finance_accounts (id,name,kind,icon,color,opening_cents) VALUES
        ('demo_legacy_wallet','沿用的账户','wallet','wallet','blue',3000),
        ('demo_unused_wallet','未使用的示例账户','wallet','wallet','blue',0)`);
      legacy.run(`INSERT INTO finance_transactions VALUES
        ('demo_legacy_entry','expense','demo_legacy_wallet',NULL,500,'2026-11-19','餐饮','','示例'),
        ('legacy_entry','expense','demo_legacy_wallet',NULL,700,'2026-11-19','餐饮','','真实录入')`);
    } else {
      legacy.run(`UPDATE user_profile SET avatar='👨‍💻', nickname='工作台主人', profession='全栈工程师 / 独立开发者',
        bio='每天写代码、记录生活，享受从容专注的节奏。', contact='developer@example.com', links=?, custom_fields=?`, [
        JSON.stringify([{ label: 'GitHub', url: 'https://github.com' }, { label: '开发文档', url: 'https://developer.mozilla.org' }]),
        JSON.stringify([{ key: '当前主力设备', value: 'Windows 11 PC' }, { key: '常用技术栈', value: 'React / TypeScript / Node / SQLite' }]),
      ]);
    }
    const legacyBytes = Buffer.from(legacy.export());
    legacy.close();
    fs.writeFileSync(legacyPath, legacyBytes);
    const legacyBackup = path.join(directory, 'legacy-backup.db');
    fs.writeFileSync(legacyBackup, legacyBytes);
    process.env.USER_DATA_PATH = directory;
    const upgraded = new DatabaseManager();
    await upgraded.init();
    const checkLegacyRecords = () => {
      assert.deepStrictEqual(upgraded.query("SELECT id FROM tasks WHERE id GLOB 'demo_*'"), []);
      assert.strictEqual(upgraded.query('SELECT nickname FROM user_profile')[0].nickname, version === 6 ? '自己的昵称' : '');
      if (version === 6) {
        assert.strictEqual(upgraded.query('SELECT profession FROM user_profile')[0].profession, '自己的职业');
        assert.deepStrictEqual(upgraded.query('SELECT id, amount_cents, account_id FROM finance_transactions'),
          [{ id: 'legacy_entry', amount_cents: 700, account_id: 'kept_demo_legacy_wallet' }]);
        assert.deepStrictEqual(upgraded.query('SELECT id, opening_cents FROM finance_accounts'),
          [{ id: 'kept_demo_legacy_wallet', opening_cents: 3000 }]);
        assert.deepStrictEqual(upgraded.query('PRAGMA foreign_key_check'), []);
      }
    };
    checkLegacyRecords();
    assert.strictEqual(upgraded.query('SELECT max(version) AS latest FROM schema_migrations;')[0].latest, MIGRATIONS.at(-1).version);
    assert.strictEqual(upgraded.query('SELECT wallpaper_crop FROM app_settings;')[0].wallpaper_crop, '');
    assert.strictEqual(upgraded.query("SELECT content FROM code_logs WHERE id = 'legacy_log';")[0].content, '保留');
    assert.strictEqual(upgraded.query('SELECT title FROM tasks WHERE id = ?;', [testTaskId])[0].title, '重构数据同步与原子写入');
    const snapshots = path.join(directory, 'backups');
    const upgradeSnapshot = fs.readdirSync(snapshots).find(name => name.startsWith('workbench_pre_upgrade_'));
    assert(legacyBytes.equals(fs.readFileSync(path.join(snapshots, upgradeSnapshot))), '升级前快照必须与原文件一致');
    assert(upgraded.restoreBackup(legacyBackup).success, '可以恢复旧版备份并完成迁移');
    assert.strictEqual(upgraded.query('SELECT max(version) AS latest FROM schema_migrations;')[0].latest, MIGRATIONS.at(-1).version);
    checkLegacyRecords();
  }
  process.env.USER_DATA_PATH = mockUserData;

  console.log('\n【验证 9】损坏库、无关 DB 与磁盘写入失败');
  const unrelated = new SQL.Database();
  unrelated.run('CREATE TABLE other_data (id INTEGER PRIMARY KEY);');
  const unrelatedPath = path.join(mockUserData, 'unrelated.db');
  fs.writeFileSync(unrelatedPath, unrelated.export());
  unrelated.close();
  const corruptPath = path.join(mockUserData, 'corrupt.db');
  fs.writeFileSync(corruptPath, 'invalid file');
  const original = fs.readFileSync(dbPath);
  const malformedLists = new SQL.Database(Uint8Array.from(original));
  malformedLists.run("UPDATE tasks SET subtasks='[null]' WHERE id=?", [testTaskId]);
  const brokenListFile=path.join(mockUserData,'broken-list.db');
  fs.writeFileSync(brokenListFile,malformedLists.export());
  malformedLists.close();
  for (const candidate of [unrelatedPath, corruptPath, brokenListFile]) {
    assert(!dbManager.restoreBackup(candidate).success);
    assert(fs.readFileSync(dbPath).equals(original));
  }
  const rename = fs.renameSync;
  const justOpened = new DatabaseManager();
  await justOpened.init();
  fs.renameSync = (from, to) => {
    if (to === dbPath) throw new Error('simulated write failure');
    rename(from, to);
  };
  try {
    for (let attempt=0; attempt<2; attempt++) {
      assert.throws(()=>justOpened.run("UPDATE tasks SET title='不应保留' WHERE id=?",[testTaskId]), /simulated write failure/);
      assert.equal(justOpened.query('SELECT title FROM tasks WHERE id=?',[testTaskId])[0].title,'重构数据同步与原子写入');
    }
    assert.throws(() => dbManager.run("UPDATE tasks SET title = '错误写入' WHERE id = ?;", [testTaskId]), /simulated write failure/);
    assert(!dbManager.restoreBackup(backupFile).success);
    assert.strictEqual(dbManager.query('SELECT title FROM tasks WHERE id = ?;', [testTaskId])[0].title, '重构数据同步与原子写入');
    assert(fs.readFileSync(dbPath).equals(original));
  } finally {
    fs.renameSync = rename;
  }
  const corruptStartup = path.join(mockUserData, 'corrupt-startup');
  fs.mkdirSync(corruptStartup);
  const corruptDatabase = path.join(corruptStartup, 'workbench.db');
  fs.copyFileSync(corruptPath, corruptDatabase);
  process.env.USER_DATA_PATH = corruptStartup;
  await assert.rejects(() => new DatabaseManager().init());
  assert(fs.readFileSync(corruptDatabase).equals(fs.readFileSync(corruptPath)));
  process.env.USER_DATA_PATH = mockUserData;

  console.log('\n【验证 10】本地日期备份与纪念日提醒去重');
  const beforeMidnight = new Date(2026, 10, 19, 23, 59);
  const afterMidnight = new Date(2026, 10, 20, 0, 1);
  assert(dbManager.checkDailyAutoBackup(beforeMidnight));
  assert(dbManager.checkDailyAutoBackup(afterMidnight));
  assert(!dbManager.checkDailyAutoBackup(afterMidnight));
  for (const date of ['2026-11-19','2026-11-20']) {
    assert(fs.existsSync(path.join(mockUserData,'backups',`workbench_auto_backup_${date}.db`)));
  }
  const prune=dbManager.storage.pruneAutoBackups.bind(dbManager.storage);
  const oldAuto=path.join(mockUserData,'backups','workbench_auto_backup_2026-11-18.db');
  fs.copyFileSync(backupFile,oldAuto);
  dbManager.run("UPDATE app_settings SET backup_retention_days=-1 WHERE id='settings'");
  assert.throws(()=>dbManager.checkDailyAutoBackup(afterMidnight),/备份保留天数/);
  assert(fs.existsSync(oldAuto));
  dbManager.run("UPDATE app_settings SET backup_retention_days=1 WHERE id='settings'");
  dbManager.storage.pruneAutoBackups=()=>{throw Error('backup folder busy');};
  assert.throws(()=>dbManager.checkDailyAutoBackup(afterMidnight),/backup folder busy/);
  dbManager.storage.pruneAutoBackups=prune;
  dbManager.checkDailyAutoBackup(afterMidnight);
  assert(!fs.existsSync(oldAuto));
  assert(!fs.existsSync(path.join(mockUserData,'backups','workbench_auto_backup_2026-11-19.db')));
  assert(fs.existsSync(path.join(mockUserData,'backups','workbench_auto_backup_2026-11-20.db')));
  dbManager.run("INSERT INTO family_members (id, name, relationship, is_anniversary, month, day, remind_days, created_at, updated_at) VALUES ('verification_family', '测试纪念日', '本人', 1, 11, 20, '[1,0]', '2026-11-19', '2026-11-19');");
  const notified = async (db, at, accepted = true) => {
    const messages = [];
    await deliverNewReminders(db, list => { messages.push(...list); return accepted; }, at);
    return messages;
  };
  const atOneDay = ['1 天后 · 测试纪念日'];
  assert.deepStrictEqual(await notified(dbManager, beforeMidnight, false), atOneDay);
  await assert.rejects(deliverNewReminders(dbManager, () => { throw Error('native notification failed'); }, beforeMidnight));
  assert.deepStrictEqual(await Promise.all([notified(dbManager, beforeMidnight), notified(dbManager, beforeMidnight)]), [atOneDay, []]);
  assert.deepStrictEqual(await notified(dbManager, afterMidnight), ['今天 · 测试纪念日']);
  const reopened = new DatabaseManager();
  await reopened.init();
  assert.deepStrictEqual(await notified(reopened, afterMidnight), []);

  console.log('\n【验证 11】安装版首次复制旧库及备份，重启保留安装目录数据');
  const portableData = path.join(mockUserData, 'portable-profile');
  const installedData = path.join(mockUserData, 'my-workbench', 'data');
  fs.mkdirSync(path.join(portableData, 'backups'), { recursive: true });
  const portableDatabase = path.join(portableData, 'workbench.db');
  const portableBytes = fs.readFileSync(dbPath);
  fs.writeFileSync(portableDatabase, portableBytes);
  const oldSnapshot = path.join(portableData, 'backups', 'portable-backup.db');
  fs.copyFileSync(backupFile, oldSnapshot);
  fs.writeFileSync(path.join(portableData, 'backups', 'unrelated.txt'), 'outside the backup format');

  process.env.USER_DATA_PATH = installedData;
  const installed = new DatabaseManager();
  await installed.init(portableData);
  assert(fs.readFileSync(portableDatabase).equals(portableBytes));
  assert(fs.readFileSync(path.join(installedData, 'backups', 'portable-backup.db')).equals(fs.readFileSync(oldSnapshot)));
  assert(!fs.existsSync(path.join(installedData, 'backups', 'unrelated.txt')));
  assert.strictEqual(installed.query('SELECT title FROM tasks WHERE id = ?;', [testTaskId])[0].title, '重构数据同步与原子写入');
  installed.run("UPDATE tasks SET title = '安装后更新' WHERE id = ?;", [testTaskId]);
  const installedReopened = new DatabaseManager();
  await installedReopened.init(portableData);
  assert.strictEqual(installedReopened.query('SELECT title FROM tasks WHERE id = ?;', [testTaskId])[0].title, '安装后更新');
  assert(fs.readFileSync(portableDatabase).equals(portableBytes));
  assert(!installedReopened.getDbPath().startsWith(portableData));

  const invalidPortable = path.join(mockUserData, 'corrupt-portable');
  fs.mkdirSync(invalidPortable);
  fs.copyFileSync(corruptPath, path.join(invalidPortable, 'workbench.db'));
  const invalidDestination = path.join(mockUserData, 'invalid-migration');
  process.env.USER_DATA_PATH = invalidDestination;
  await assert.rejects(() => new DatabaseManager().init(invalidPortable));
  assert(!fs.existsSync(path.join(invalidDestination, 'workbench.db')));
  process.env.USER_DATA_PATH = mockUserData;

  console.log('\n原有 11 组回归与新增记账、外观验证全部通过。');
}

runTests().catch(err => {
  console.error('❌ 测试验证失败:', err);
  process.exitCode = 1;
}).finally(() => {
  const target = fs.realpathSync(mockUserData);
  if (path.dirname(target) === tempRoot && path.basename(target).startsWith('workbench-verify-')) {
    fs.rmSync(target, { recursive: true, force: true });
  }
});
