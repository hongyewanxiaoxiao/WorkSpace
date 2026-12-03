const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { DatabaseManager } = require('../dist-electron/electron/db/database');
const { registerHandlers } = require('../dist-electron/core/handlers');
const { createWorkbenchAPI } = require('../dist-electron/core/api');
const { deliverNewReminders } = require('../dist-electron/core/lib/reminders');
const { createMaintenance } = require('../dist-electron/core/lib/maintenance');
const tmp = fs.realpathSync(os.tmpdir()),
  root = fs.mkdtempSync(path.join(tmp, 'workbench-bundle-'));
const bytesHash = (b) => createHash('sha256').update(b).digest('hex');
async function workspace(name, actions = {}) {
  process.env.USER_DATA_PATH = path.join(root, name);
  const database = new DatabaseManager();
  await database.init();
  const handlers = new Map();
  registerHandlers(
    database,
    (c, f) => handlers.set(c, f),
    actions,
    () => {}
  );
  return { database, api: createWorkbenchAPI({ invoke: (c, ...args) => handlers.get(c)(...args), onBeforeClose: () => () => {} }) };
}

async function verifyCloseDuringWrites() {
  const requests = new Map();
  let beforeClose;
  const api = createWorkbenchAPI({
    invoke: channel => new Promise((resolve,reject) => requests.set(channel,{resolve,reject})),
    onBeforeClose: handler => {beforeClose=handler; return () => {};},
  });
  const nextTurn = promise => Promise.race([promise, new Promise(resolve => setImmediate(()=>resolve('pending')))]);
  const read=api.tasks.getAll(), link=api.system.openExternal('https://example.com');
  assert.equal(await nextTurn(beforeClose()),true, 'read and browser launch must not delay a close');
  requests.get('task:getAll').resolve([]);
  requests.get('system:openExternal').resolve({success:true});
  await Promise.all([read,link]);

  const form = api.tasks.create({title:'提交时关闭'}).then(()=>api.profile.update({profession:'后续写入'}));
  const remove = api.system.onBeforeClose(async () => {
    await api.notes.save({content:'退出时的草稿'});
    return true;
  });
  const closing = beforeClose();
  assert.equal(await nextTurn(closing),'pending');
  requests.get('task:create').resolve({success:true});
  requests.get('note:save').resolve({success:true});
  assert.equal(await nextTurn(closing),'pending', 'follow-up write still in flight');
  requests.get('profile:update').resolve({success:true});
  await form;
  assert.equal(await closing,true);
  remove();

  const rejected = assert.rejects(api.ledger.setBudget('2026-12',100),/disk/);
  const veto = beforeClose();
  requests.get('ledger:budget').reject(Error('disk full'));
  await rejected;
  assert.equal(await veto,false);
  assert.equal(await beforeClose(),true, 'the next close is independent');
  const restore=api.backup.importDialog(), waitRestore=beforeClose();
  requests.get('backup:importDialog').resolve({success:false,message:'文件损坏'});
  assert.equal((await restore).success,false);
  assert.equal(await waitRestore,false);
  const cancel=api.backup.exportDialog(), waitCancel=beforeClose();
  requests.get('backup:exportDialog').resolve({success:false,canceled:true});
  await cancel;
  assert.equal(await waitCancel,true);
}

async function verifyTaskContract({api, database}) {
  const {id} = await api.tasks.create({title:'  快速录入  '});
  const task = async () => (await api.tasks.getAll()).find(row => row.id === id);
  const original = await task();
  assert.deepEqual([original.title, original.status, original.priority], ['快速录入', 'todo', 'medium']);
  await assert.rejects(api.tasks.create({}), /任务标题/);
  for (const [change, error] of [[{title:'　 '}, /标题/], [{status:'hold'}, /状态/], [{priority:'top'}, /优先级/]]) {
    await assert.rejects(api.tasks.create({title:'无效项', ...change}), error);
    await assert.rejects(api.tasks.update(id, {description:'不得部分写入', ...change}), error);
  }
  await assert.rejects(api.tasks.toggleStatus(id, undefined), /状态/);
  await assert.rejects(api.tasks.toggleStatus(id, 'closed'), /状态/);
  assert.deepEqual(await task(), original);

  database.run("UPDATE tasks SET title='',status='历史状态',priority='历史优先级' WHERE id=?", [id]);
  await api.tasks.update(id, {description:'补充历史记录'});
  const legacy = await task();
  assert.deepEqual([legacy.title, legacy.status, legacy.priority], ['', '历史状态', '历史优先级']);
  await api.tasks.update(id, {title:'修订后的标题', status:'in_progress', priority:'urgent'});
  await api.tasks.toggleStatus(id, 'completed');
  const corrected = await task();
  assert.equal(corrected.priority, 'urgent');
  assert(corrected.completed_at && corrected.status === 'completed');
}

async function verifyOverlappingReminders() {
  const {database, api} = await workspace('maintenance');
  await api.settings.update({auto_backup:false});
  const now = new Date();
  const today = {relationship:'家人', calendar_type:'solar', month:now.getMonth()+1,
    day:now.getDate(), remind_days:[0], repeat_yearly:1, is_anniversary:1};
  await api.family.create({...today, name:'一号验收纪念日'});
  let accept;
  const messages = [];
  const maintain = createMaintenance(database, async (_, body) => {
    messages.push(body);
    if (messages.length === 1) await new Promise(resolve => { accept = resolve; });
    return true;
  }, () => {});
  const first = maintain();
  assert.equal(typeof accept, 'function');
  await api.family.create({...today, name:'二号验收纪念日'});
  void maintain();
  accept();
  await first;
  await maintain(true);
  for (const name of ['一号验收纪念日','二号验收纪念日'])
    assert.equal(messages.filter(body => body.includes(name)).length, 1);
}

(async () => {
  await verifyCloseDuringWrites();
  await verifyOverlappingReminders();
  const a = await workspace('source'),
    name = 'wall-' + 'a'.repeat(32) + '.png';
  await verifyTaskContract(a);
  const media = fs.readFileSync(path.resolve('src/assets/alpine-lake.png'));
  const backdrop = path.join(a.database.getDataDir(), 'backgrounds');
  fs.mkdirSync(backdrop, { recursive: true });
  fs.writeFileSync(path.join(backdrop, name), media);
  await a.api.settings.update({ wallpaper: name, sidebar_mode: 'compact', notify_lead_days: [3, 0] });
  const task = (await a.api.tasks.create({ title: '档案，进行中', status: 'in_progress', is_archived: 1 }))
    .id;
  const hit = (await a.api.search.global('档案，进行中')).find((r) => r.id === task);
  assert(hit.subtitle.includes('进行中') && hit.subtitle.includes('已归档'));
  await a.api.tasks.update(task, { is_archived: 0 });
  assert((await a.api.tasks.getAll()).some((r) => r.id === task));
  const subtasks = [{id:'step', title:'复核', completed:true}];
  await a.api.tasks.update(task, {tags:['修订', '中文'], subtasks});
  await assert.rejects(a.api.tasks.update(task, {tags:[null]}));
  await assert.rejects(a.api.family.delete('already-deleted'));
  const savedProfile = await a.api.profile.get();
  await a.api.profile.update({profession:'编辑'});
  assert.deepEqual((await a.api.profile.get()).links, savedProfile.links);
  const literal = (await a.api.notes.save({title:'质量_%!'})).id;
  await a.api.notes.save({title:'质量Xabc!'});
  assert.deepEqual((await a.api.search.global('质量_%!')).map(row=>row.id), [literal]);
  await a.api.notes.save({id:literal,is_deleted:1,is_archived:1});
  assert((await a.api.notes.getAll({includeDeleted:true,search:'_%!'})).some(row=>row.id===literal));
  const provider = (await a.api.ai.create({name:'额度实测',limit_5h:4,used_5h:3,used_weekly:3})).id;
  const usage = await a.api.ai.recordUsage(provider,5);
  assert.equal(usage.used_5h,8);
  assert.equal(usage.used_weekly,8);
  await assert.rejects(a.api.ai.recordUsage(provider,Number.MAX_SAFE_INTEGER));
  await assert.rejects(a.api.ai.resetWeekly('missing'));
  for (const change of [{limit_5h:-1},{used_weekly:NaN},{limit_weekly:Infinity},{used_5h:1.5},{window_5h_hours:0},{window_5h_hours:NaN}]) {
    await assert.rejects(a.api.ai.create({name:'错误配额',...change}));
    await assert.rejects(a.api.ai.update(provider,change));
  }
  await a.api.ai.update(provider,{limit_5h:0,used_5h:0,window_5h_hours:0.5});
  assert.equal((await a.api.ai.start5hCountdown(provider,0.5,true)).used_5h,0);
  const family = {
    calendar_type: 'solar',
    month: 3,
    day: 15,
    is_anniversary: 1,
    repeat_yearly: 1,
    relationship: '家人',
  };
  for (const [n, days] of [
    ['继承提醒', null],
    ['单独提醒', [1]],
    ['关闭提醒', []],
  ])
    await a.api.family.create({ ...family, name: n, remind_days: days });
  const found = await a.api.family.getAll();
  await assert.rejects(a.api.family.create({...family, name:'错误日期', month:4, day:31}));
  const leap = (await a.api.family.create({...family,name:'公历闰日',month:2,day:29})).id;
  await assert.rejects(a.api.family.update(leap,{day:30}),/月份和日期/);
  await a.api.family.update(leap,{calendar_type:'lunar',month:12,day:30});
  await assert.rejects(a.api.family.update(leap,{day:31}),/月份和日期/);
  await assert.rejects(a.api.family.update(leap,{month:13}),/月份和日期/);
  assert.deepEqual((await a.api.family.getAll()).filter(item=>item.id===leap).map(item=>[item.month,item.day]), [[12,30]]);
  assert.deepEqual(found.find((f) => f.name === '继承提醒').remind_days, null);
  assert.deepEqual(found.find((f) => f.name === '关闭提醒').remind_days, []);
  const reminders = [];
  await deliverNewReminders(a.database, list => { reminders.push(...list); return true; }, new Date(2027, 2, 12, 8));
  assert(
    reminders.some((s) => s.includes('继承提醒')) &&
      !reminders.some((s) => s.includes('单独提醒') || s.includes('关闭提醒'))
  );
  const deliveredId = found.find(f=>f.name==='继承提醒').id;
  assert(a.database.query('SELECT 1 FROM anniversary_reminders WHERE member_id=?',[deliveredId]).length);
  await a.api.family.delete(deliveredId);
  assert(!a.database.query('SELECT 1 FROM anniversary_reminders WHERE member_id=?',[deliveredId]).length);
  const bundle = path.join(root, 'valid.workbench.zip');
  assert.deepEqual(a.database.exportBackup(bundle, true), { success: true });
  const b = await workspace('destination');
  assert(b.database.restoreBackup(bundle, true).success);
  assert.equal((await b.api.settings.get()).sidebar_mode, 'compact');
  assert.equal((await b.api.settings.get()).wallpaper, name);
  assert.equal(
    bytesHash(fs.readFileSync(path.join(b.database.getDataDir(), 'backgrounds', name))),
    bytesHash(media)
  );
  assert((await b.api.tasks.getAll()).some((r) => r.id === task));
  const restoredTask = (await b.api.tasks.getAll()).find(row => row.id === task);
  assert.deepEqual(restoredTask.tags,['修订','中文']);
  assert.deepEqual(restoredTask.subtasks,subtasks);
  const bytes = fs.readFileSync(bundle),
    member = Buffer.from('backgrounds/' + name);
  const at = bytes.indexOf(member),
    header = at - 30;
  assert(at > 30 && bytes.readUInt32LE(header) === 0x04034b50);
  const payload = at + member.length + bytes.readUInt16LE(header + 28);
  bytes[payload + 110] ^= 1;
  const damaged = path.join(root, 'damaged.workbench.zip');
  fs.writeFileSync(damaged, bytes);
  const original = fs.readFileSync(b.database.getDbPath());
  assert(!b.database.restoreBackup(damaged, true).success);
  assert.deepEqual(fs.readFileSync(b.database.getDbPath()), original);
  const c = await workspace('write-failure'),
    writer = c.database.storage.writeDatabase.bind(c.database.storage);
  const oldDb = fs.readFileSync(c.database.getDbPath());
  c.database.storage.writeDatabase = () => {
    throw Error('simulated storage write failure');
  };
  assert(!c.database.restoreBackup(bundle, true).success);
  assert.deepEqual(fs.readFileSync(c.database.getDbPath()), oldDb);
  assert.deepEqual(fs.readdirSync(path.join(c.database.getDataDir(), 'backgrounds')), []);
  c.database.storage.writeDatabase = writer;
  const collision = Buffer.from('existing user-owned media');
  fs.writeFileSync(path.join(c.database.getDataDir(), 'backgrounds', name), collision);
  assert(c.database.restoreBackup(bundle, true).success);
  const restored = (await c.api.settings.get()).wallpaper;
  assert.notEqual(restored, name);
  assert.deepEqual(fs.readFileSync(path.join(c.database.getDataDir(), 'backgrounds', name)), collision);
  assert.deepEqual(fs.readFileSync(path.join(c.database.getDataDir(), 'backgrounds', restored)), media);
  const finish = c.database.storage.finishFull.bind(c.database.storage);
  c.database.storage.finishFull = committed => { finish(committed); throw Error('stage cleanup failure'); };
  const warning = c.database.restoreBackup(bundle,true);
  assert(warning.success && warning.message.includes('stage cleanup failure'));
  c.database.storage.finishFull = finish;
  const afterCleanup = (await c.api.settings.get()).wallpaper;
  assert.equal(afterCleanup,restored);
  assert.deepEqual(fs.readdirSync(path.join(c.database.getDataDir(),'backgrounds')).sort(), [name,restored].sort());
  assert.deepEqual(fs.readFileSync(path.join(c.database.getDataDir(),'backgrounds',afterCleanup)),media);

  process.env.USER_DATA_PATH = path.join(root,'migrated-with-wallpaper');
  const migrated = new DatabaseManager(), dest = path.join(process.env.USER_DATA_PATH,'backgrounds');
  fs.mkdirSync(dest,{recursive:true});
  fs.writeFileSync(path.join(dest,name),collision);
  let opens=0;
  const open=migrated.storage.open.bind(migrated.storage);
  migrated.storage.open=(...args)=>{opens++;return open(...args);};
  await Promise.all([migrated.init(a.database.getDataDir()),migrated.init(a.database.getDataDir())]);
  assert.equal(opens,1);
  const copied=migrated.query("SELECT wallpaper FROM app_settings WHERE id='settings'")[0].wallpaper;
  assert.notEqual(copied,name);
  assert.deepEqual(fs.readFileSync(path.join(dest,name)),collision);
  assert.deepEqual(fs.readFileSync(path.join(dest,copied)),media);

  let started, release;
  const waiting = new Promise(resolve=>{started=resolve;}), gate = new Promise(resolve=>{release=resolve;});
  const registered=[];
  const prefs=await workspace('preferences',{configureStartup:async enabled=>{
    registered.push(enabled);
    if(enabled){started();await gate;}
  }});
  const enable=prefs.api.settings.update({launch_at_startup:true});
  await waiting;
  const disable=prefs.api.settings.update({launch_at_startup:false});
  release(); await Promise.all([enable,disable]);
  assert.deepEqual(registered,[true,false]);
  assert.equal((await prefs.api.settings.get()).launch_at_startup,false);
  await assert.rejects(prefs.api.settings.update({backup_retention_days:-5}));
  const writerBefore=prefs.database.storage.writeDatabase;
  prefs.database.storage.writeDatabase=()=>{throw Error('unchanged settings should not write');};
  try { await prefs.api.settings.update({launch_at_startup:false,glass_opacity:68}); }
  finally { prefs.database.storage.writeDatabase=writerBefore; }
  fs.unlinkSync(path.join(backdrop, name));
  const saved = fs.readFileSync(bundle);
  assert(!a.database.exportBackup(bundle, true).success);
  assert.deepEqual(fs.readFileSync(bundle), saved);
  console.log(
    '✓ 在途退出、任务标题/状态/优先级写入与旧记录修正、任务清单与标签、归档与字面搜索、资料部分保存、公农历月日、AI 配额数值、登录项并发、继承提醒、完整备份恢复、同名媒体迁移、清理失败、写入回滚'
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    if (path.dirname(root) === tmp && path.basename(root).startsWith('workbench-bundle-'))
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
  });
