// Exercises the real Windows dialogs and two independent data directories.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { execFileSync } = require('node:child_process'),
  { desktop } = require('./upgrade-driver'),
  { waitFor } = require('./desktop-driver');
const out = path.resolve(process.argv[3] || 'release/verification-' + require('../package.json').version),
  ffmpeg = process.argv[2] || 'ffmpeg';
const release = fs.realpathSync(path.resolve('release')),
  root = fs.mkdtempSync(path.join(release, '.qa-upgrade-'));
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
async function run() {
  const original = path.join(root, 'source'),
    restored = path.join(root, 'restored'),
    bundle = path.join(root, '迁移.workbench.zip');
  fs.mkdirSync(out, { recursive: true });
  let a = await desktop(original);
  try {
    const ids = await a.run(async () => {
      const note = (
        await electronAPI.notes.save({
          title: '迁移验收笔记',
          content: '中文原稿保存在这里',
          is_archived: 1,
          note_type: 'text',
        })
      ).id;
      const task = (
        await electronAPI.tasks.create({
          title: '验收来源与归档',
          source_note_id: note,
          status: 'in_progress',
        })
      ).id;
      await electronAPI.settings.update({ notify_lead_days: [3, 0] });
      await electronAPI.ai.create({name:'验收额度计算',model_name:'计数测试',provider_type:'custom',
        limit_5h:10,used_5h:8,reset_5h_at:new Date(Date.now()+3600000).toISOString(),limit_weekly:20,used_weekly:5});
      await electronAPI.ledger.saveAccount(null, {
        name: '验收储蓄卡', kind: 'debit', icon: 'bank', color: 'blue',
        opening_cents: 100000, limit_cents: 0, included: 1, archived: 0, note: '', last_four: '',
      });
      return { task, note };
    });
    // Reload as a normal restart would, so subscription state matches the committed fixtures.
    await a.client.send('Page.reload');
    await a.until(() => !!document.querySelector('.dashboard-hero'));
    await a.click('.nav-button[aria-label="任务与项目"]');
    const rowAction = async (title) =>
      a.until((title) => {
        const heading = [...document.querySelectorAll('.tasks-page h3')].find((e) =>
          e.textContent.includes('验收来源与归档')
        );
        let row = heading;
        while (row && !row.querySelector('[title="' + title + '"]')) row = row.parentElement;
        if (!row) return false;
        row.querySelector('[title="' + title + '"]').click();
        return true;
      }, title);
    await rowAction('归档任务');
    await a.until(
      async (id) =>
        (await electronAPI.tasks.getAll({ includeArchived: true })).some((t) => t.id === id && t.is_archived),
      ids.task
    );
    await a.until(() => {
      const b = [...document.querySelectorAll('.tasks-page button')].find((e) =>
        e.textContent.startsWith('已归档')
      );
      if (b) b.click();
      return !!b;
    });
    await rowAction('取消归档');
    await a.click('.header-search');
    await a.run(() => {
      const field = document.querySelector('[role=dialog] input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '验收来源与归档');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await a.until(() => {
      const b = [...document.querySelectorAll('[role=dialog] button')].find((e) =>
        e.textContent.includes('验收来源与归档')
      );
      if (b) b.click();
      return !!b;
    });
    await a.until(() => {
      const b = document.querySelector('.note-source button');
      if (b) b.click();
      return !!b;
    });
    await a.until(() => document.querySelector('#note-title')?.value === '迁移验收笔记');
    await a.click('.nav-button[aria-label="AI 控制台"]');
    await a.until(()=>{const page=document.querySelector('.ai-console-page');return page?.textContent.includes('剩余 2 次 (20%)') && page.textContent.includes('剩余 15 次 (75%)')});
    await a.click('[aria-label="收起导航"]');
    await a.until(async()=>document.querySelector('.app-sidebar').dataset.compact==='true' && (await electronAPI.settings.get()).sidebar_mode==='compact');
    await a.click('.nav-button[aria-label="记账本"]');
    await a.click('.picker-trigger[aria-label="筛选账户"]');
    const accountName=await a.run(async()=>(await electronAPI.ledger.get()).accounts.find(x=>!x.archived).name);
    await a.until(()=>document.activeElement?.matches('.picker-search input'));
    await a.client.send('Input.insertText',{text:accountName});
    await a.until(n=>[...document.querySelectorAll('.picker-position:not([inert]) [role=option]')].every(e=>e.textContent.includes(n)),accountName);
    await a.click('.picker-position:not([inert]) [role=option]',accountName);
    await a.until(n=>document.querySelector('.picker-trigger[aria-label="筛选账户"]')?.textContent===n,accountName);
    await a.click('.ledger-page .page-heading .primary','记一笔');
    await a.run(()=>{for(const [name,value] of [['amount','6.17'],['category','验收手写分类'],['merchant','手写分类交易']]){
      const el=document.querySelector('[role=dialog] input[name="'+name+'"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));
    }});
    await a.click('[role=dialog] button[type=submit]');
    await a.until(async()=>(await electronAPI.ledger.get()).entries.some(e=>e.category==='验收手写分类'&&e.amount_cents===617));
    await a.click('.nav-button[aria-label="设置与备份"]');
    assert.equal(
      await a.run(() => document.querySelectorAll('.settings-page .appearance-controls').length),
      0
    );
    await a.click('[aria-label="快捷外观"]');
    await a.click('.appearance-popover button', '导入图片或视频');
    const media = path.join(root, '水纹.mp4');
    execFileSync(
      ffmpeg,
      [
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=384x216:rate=24',
        '-t',
        '1.4',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-y',
        media,
      ],
      { windowsHide: true }
    );
    await a.win('file', media);
    await a.until(() => document.querySelector('.wallpaper-crop-dialog video')?.readyState >= 2);
    const crop = { x: .68, y: .28, zoom: 1.55 };
    await a.run(next => {
      for (const [label, value] of [['缩放', next.zoom], ['水平位置', next.x], ['垂直位置', next.y]]) {
        const field = document.querySelector(`.wallpaper-crop-dialog input[aria-label="${label}"]`);
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, String(value * 100));
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, crop);
    await a.click('.wallpaper-crop-dialog[role="dialog"] button', '应用裁切');
    await a.until(() => document.querySelector('.wallpaper-art video')?.readyState >= 2);
    await a.click('[aria-label="关闭外观"]');
    await a.click('.settings-page button', '导出完整备份');
    await a.win('file', bundle);
    await waitFor(() => fs.existsSync(bundle), 'complete archive');
    await a.close();
    a = await desktop(restored);
    assert.equal(
      await a.run(async (id) => (await electronAPI.tasks.getAll()).some((t) => t.id === id), ids.task),
      false
    );
    await a.click('.nav-button[aria-label="设置与备份"]');
    await a.click('.settings-page button', '恢复备份');
    await a.win('file', bundle);
    await a.win('restoreConfirm');
    await a.until(async (id) => (await electronAPI.tasks.getAll()).some((t) => t.id === id), ids.task);
    await a.until(() => document.querySelector('video')?.currentTime > 0);
    const s = await a.run(() => electronAPI.settings.get());
    const actual = path.join(restored, 'backgrounds', s.wallpaper);
    assert.equal(hash(actual), hash(media));
    assert.deepEqual(s.wallpaper_crop, crop);
    assert.deepEqual(s.notify_lead_days, [3, 0]);
    assert.equal(s.sidebar_mode,'compact');
    await a.until(()=>document.querySelector('.app-sidebar').dataset.compact==='true');
    assert(
      fs.readdirSync(path.join(restored, 'backups')).some((n) => n.startsWith('workbench_pre_restore_'))
    );
    await a.close();
    a = await desktop(restored);
    await a.until(() => document.querySelector('video')?.currentTime > 0);
    const report = {
      mediaSHA256: hash(actual),
      archiveBytes: fs.statSync(bundle).size,
      archiveSHA256: hash(bundle),
      restoredTask: ids.task,
      wallpaperCrop: s.wallpaper_crop,
      videoResumedAfterRestart: true,
    };
    fs.writeFileSync(path.join(out, '完整迁移实测.json'), JSON.stringify(report, null, 2));
    console.log(
      '✓ 任务归档/恢复、全局搜索返回归档来源笔记、唯一外观入口、原生对话框导出带视频完整包、空目录恢复、重启续播',
      report
    );
  } finally {
    await a.close().catch(() => {});
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (path.dirname(root) === release && path.basename(root).startsWith('.qa-upgrade-'))
      await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
  });
