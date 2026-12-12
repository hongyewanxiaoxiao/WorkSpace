const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { desktop } = require('./upgrade-driver');

// Only the timing and the rejected write are injected. Successful operations use the isolated desktop database.
async function checkFrontend(app) {
  const nav = label => app.click('.nav-button[aria-label="' + label + '"]');
  const field = (selector, value) => app.run((selector, value) => {
    const input = document.querySelector(selector);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, selector, value);

  await nav('个人资料');
  const nickname = '.profile-page .settings-grid input';
  await app.until(s => !!document.querySelector(s), nickname);
  const avatars = () => [...document.querySelectorAll('.avatar-option')].map(button => button.textContent);
  const order = await app.run(avatars);
  await app.click('.avatar-option', '🌿');
  assert.deepEqual(await app.run(avatars), order, '选择头像时按钮不应重排');
  await app.run(() => {
    const save = electronAPI.profile.update;
    electronAPI.profile.update = async (...args) => {
      electronAPI.profile.update = save;
      await new Promise(resolve => { window.releaseProfileWrite = resolve; });
      return save(...args);
    };
  });
  await field(nickname, '第一次提交');
  await app.click('.profile-page button[type=submit]');
  await app.until(() => typeof window.releaseProfileWrite === 'function');
  await field(nickname, '提交后继续输入');
  await app.run(() => window.releaseProfileWrite());
  await app.until(() => !document.querySelector('.profile-page button[type=submit]').disabled);
  assert.equal(await app.run(s => document.querySelector(s).value, nickname), '提交后继续输入');
  assert.equal(await app.run(async () => (await electronAPI.profile.get()).nickname), '第一次提交');
  await app.click('.profile-page button[type=submit]');
  await app.until(async () => (await electronAPI.profile.get()).nickname === '提交后继续输入');

  await app.click('[aria-label="快捷外观"]');
  const accent = await app.run(async () => (await electronAPI.settings.get()).accent_color === 'green' ? 'teal' : 'green');
  await app.run(() => {
    const update = electronAPI.settings.update;
    electronAPI.settings.update = async () => {
      electronAPI.settings.update = update;
      throw Error('测试外观写入中断');
    };
  });
  await app.click('.appearance-popover button[data-color="' + accent + '"]');
  await app.until(() => document.querySelector('.toast-stack')?.textContent.includes('测试外观写入中断'));
  await app.click('[aria-label="关闭外观"]');
  await nav('AI 控制台');
  await app.until(async wanted => (await electronAPI.settings.get()).accent_color === wanted, accent);

  const provider = await app.run(async () => {
    const { id } = await electronAPI.ai.create({ name: '前端顺序测试', limit_5h: 10, limit_weekly: 10 });
    const list = electronAPI.ai.getAll;
    let calls = 0;
    electronAPI.ai.getAll = async (...args) => {
      const current = await list(...args);
      if (++calls === 1) await new Promise(resolve => { window.releaseOldRead = resolve; });
      else electronAPI.ai.getAll = list;
      return current;
    };
    window.dispatchEvent(new Event('focus'));
    return id;
  });
  await app.until(() => typeof window.releaseOldRead === 'function');
  await app.run(async id => {
    await electronAPI.ai.update(id, { name: '前端最新记录' });
    window.dispatchEvent(new Event('focus'));
  }, provider);
  await app.until(() => document.querySelector('.ai-console-page')?.textContent.includes('前端最新记录'));
  await app.run(async () => {
    window.releaseOldRead();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  assert(await app.run(() => document.querySelector('.ai-console-page').textContent.includes('前端最新记录')));
  await checkPageEdits(app, nav, field);
  await checkNotes(app, nav, field);
}

async function checkNotes(app, nav, field) {
  const content = '记'.repeat(24) + '🌿继续写';
  const open = () => app.click('.app-header button', '快速记录');
  const area = '[role=dialog].capture-dialog textarea';
  await app.run(() => electronAPI.notes.save({ title: '记录甲', content: '第一条' }));
  await open();
  await field(area, content);
  await app.click('[role=dialog].capture-dialog button', '记一笔');
  await app.click('[role=dialog].ledger-dialog button', '取消');
  await open();
  assert.equal(await app.run(s => document.querySelector(s).value, area), content);
  await app.click('[role=dialog].capture-dialog button[type=submit]');
  await app.until(() => !document.querySelector('[role=dialog].capture-dialog'));
  const title = '记'.repeat(24) + '🌿…';
  assert.equal(await app.run(async text => (await electronAPI.notes.getAll()).find(n => n.content === text)?.title, content), title);

  await nav('随手记');
  await app.click('.note-entry > span', title);
  await app.until(s => document.querySelector('#note-title')?.value === s, title);
  await app.run(() => {
    const save = electronAPI.notes.save;
    electronAPI.notes.save = async note => {
      electronAPI.notes.save = save;
      await new Promise(resolve => { window.releaseNote = resolve; });
      return save(note);
    };
  });
  await field('#note-title', '记录乙');
  await app.click('.note-entry > span', '记录甲');
  await app.until(() => !!window.releaseNote);
  await app.click('.note-entry > span', title);
  await app.run(() => window.releaseNote());
  await app.until(() => document.querySelector('.note-toolbar [role=status]')?.textContent === '已保存');
  assert.equal(await app.run(() => document.querySelector('#note-title').value), '记录乙');

  await app.click('.header-search');
  await field('.palette-input input', '记录');
  await app.until(() => document.querySelectorAll('.search-result').length >= 2);
  await app.click('.palette-filters button', '笔记');
  assert(await app.run(() => document.activeElement.matches('.palette-input input')));
  const press = async (key, code) => {
    for (const type of ['keyDown', 'keyUp']) await app.client.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code });
  };
  await press('ArrowUp', 38);
  const target = await app.run(() => document.querySelector('.search-result:last-child strong').textContent);
  assert.equal(await app.run(() => document.querySelector('.search-result[aria-selected=true] strong')?.textContent), target);
  await press('Enter', 13);
  await app.until(() => !document.querySelector('[role=dialog].search-dialog'));
  assert.equal(await app.run(() => document.querySelector('#note-title').value), target);
}

async function checkPageEdits(app, nav, field) {
  const submit = '[role=dialog] button[type=submit]';
  await app.click('.ai-console-page .page-heading button');
  await field('#provider-name', '半小时额度');
  await field('#provider-window', '0.5');
  await field('#provider-week-limit', '2');
  await field('#provider-week-used', '2');
  await app.click(submit);
  await app.until(() => [...document.querySelectorAll('[data-provider-card]')].some(card =>
    card.textContent.includes('半小时额度') && card.textContent.includes('0.5小时周期额度')));

  await nav('今日总览');
  await app.until(() => !!document.querySelector('.inline-task input'));
  assert(await app.run(() => [...document.querySelectorAll('.summary-row')].some(row =>
    row.textContent.includes('半小时额度') && row.querySelector('.day-chip')?.textContent === '0 次可用')));
  await app.run(() => {
    const create = electronAPI.tasks.create;
    electronAPI.tasks.create = async task => {
      electronAPI.tasks.create = create;
      await new Promise(resolve => { window.releaseTaskWrite = resolve; });
      return create(task);
    };
  });
  await field('.inline-task input', '已提交的任务');
  await app.click('.inline-task button');
  await app.until(() => typeof window.releaseTaskWrite === 'function');
  await field('.inline-task input', '下一条任务');
  await app.run(() => window.releaseTaskWrite());
  await app.until(() => document.querySelector('.task-rows').textContent.includes('已提交的任务'));
  assert.equal(await app.run(() => document.querySelector('.inline-task input').value), '下一条任务');

  await nav('家人与纪念日');
  await app.click('.family-page .page-heading button');
  await field('#family-name', '提醒测试');
  await field('#family-year', '2e3');
  const follow = '[role=dialog] form > div > .setting-row input[role=switch]';
  await app.click(follow);
  const custom = await app.run(() => {
    const lead = [...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent === '提前 14 天');
    const before = lead.getAttribute('aria-pressed');
    lead.click();
    return before !== 'true';
  });
  await app.click(follow);
  await app.click(follow);
  await app.click(submit);
  const item = await app.until(async () => (await electronAPI.family.getAll()).find(f => f.name === '提醒测试'));
  assert.equal(item.birth_year, 2000);
  assert.equal(item.remind_days.includes(14), custom);
}

if (require.main === module) {
  (async () => {
    if (!process.argv[2]) throw Error('请指定隔离测试目录的父目录');
    const data = fs.mkdtempSync(path.join(fs.realpathSync(process.argv[2]), 'frontend-'));
    const app = await desktop(data);
    try {
      await checkFrontend(app);
      console.log('通过：头像与资料编辑、外观重试、异步回读、AI 周期与额度、连续输入、纪念日提醒、快速记录、笔记切换和键盘搜索。隔离数据位于', data);
    } finally { await app.close(); }
  })().catch(error => { console.error(error); process.exitCode = 1; });
}

module.exports = { checkFrontend };
