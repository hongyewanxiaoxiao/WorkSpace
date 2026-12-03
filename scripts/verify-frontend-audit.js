const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { desktop } = require('./upgrade-driver');

// Only the timing and the rejected write are injected. Successful operations use the isolated desktop database.
async function checkFrontend(app) {
  const nav = label => app.click('.nav-button[aria-label="' + label + '"]');
  const field = (selector, value) => app.run((selector, value) => {
    const input = document.querySelector(selector);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, selector, value);

  await nav('个人资料');
  const nickname = '.profile-page .settings-grid input';
  await app.until(s => !!document.querySelector(s), nickname);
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
}

if (require.main === module) {
  (async () => {
    if (!process.argv[2]) throw Error('请指定隔离测试目录的父目录');
    const data = fs.mkdtempSync(path.join(fs.realpathSync(process.argv[2]), 'frontend-'));
    const app = await desktop(data);
    try {
      await checkFrontend(app);
      console.log('通过：资料保存期间编辑、外观持久化重试、异步回读顺序。隔离数据位于', data);
    } finally { await app.close(); }
  })().catch(error => { console.error(error); process.exitCode = 1; });
}

module.exports = { checkFrontend };
