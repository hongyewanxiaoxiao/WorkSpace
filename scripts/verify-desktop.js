const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { extractFile } = require('@electron/asar');

const release = path.resolve(process.argv[2] || 'release/win-unpacked');
const previews = process.argv[3] && path.resolve(process.argv[3]);
const executable = path.join(release, '我的工作台.exe');
const packageVersion = JSON.parse(extractFile(path.join(release, 'resources', 'app.asar'), 'package.json').toString('utf8')).version;
const tempRoot = fs.realpathSync(os.tmpdir());
const root = fs.mkdtempSync(path.join(tempRoot, 'workbench-desktop-'));
const { sleep, waitFor, connect, evaluate } = require('./desktop-driver');

async function start(data, scale, extra = []) {
  // A covering window can suspend video and screenshots. Explicit hide/show is still tested.
  const flags = [...extra, '--disable-features=CalculateNativeWinOcclusion', '--remote-debugging-port=0', '--inspect=0', `--force-device-scale-factor=${scale}`];
  const env = { ...process.env, WORKBENCH_USER_DATA_DIR: data };
  const child = spawn(executable, flags, { cwd: release, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const pipe of [child.stderr, child.stdout]) pipe.setEncoding('utf8').on('data', chunk => { output += chunk; });
  child.on('error', error => { output += error.message; });
  let browser;
  let main;
  try {
    const url = await waitFor(() => /Debugger listening on (ws:\/\/127\.0\.0\.1:\d+\/[^\s]+)/.exec(output)?.[1], '主进程启动');
    const port = await waitFor(() => /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(output)?.[1], '桌面窗口启动');
    const page = await waitFor(async () => {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) });
      return (await response.json()).find(target => target.type === 'page' && target.url.startsWith('file:'));
    }, '打包后的本地页面');
    [main, browser] = await Promise.all([connect(url), connect(page.webSocketDebuggerUrl)]);
    const render = expression => evaluate(browser, expression);
    await waitFor(() => render('!!document.querySelector(".page-container")'), '工作台渲染');
    assert.equal(await render('location.protocol'), 'file:');
    const actualData = await render('electronAPI.settings.get().then(s => s.data_directory)');
    assert.equal(path.resolve(actualData), path.resolve(data), '必须启动在隔离数据目录');
    return {
      child, main, browser, render, env, output: () => output,
      stop: async () => {
        browser.close();
        main.close();
        if (child.exitCode === null) child.kill();
        await waitFor(() => child.exitCode !== null || child.signalCode !== null, '测试程序退出');
      },
    };
  } catch (error) {
    browser?.close();
    main?.close();
    if (child.exitCode === null) child.kill();
    throw new Error(`${error.message}\n${output.slice(-4000)}`);
  }
}

const call = (work, ...args) => `(${work.toString()})(...${JSON.stringify(args)})`;
const mainCall = call;
const where = (app, expression, description) => waitFor(() => app.render(expression), description);
const click = (app, selector, name = '') => where(app, call((selector, name) => {
  const element = [...document.querySelectorAll(selector)].find(node => !node.closest("[inert]") && !node.disabled &&
    node.getClientRects().length > 0 && (!name || node.textContent.trim().startsWith(name)));
  if (!element) return false;
  element.scrollIntoView({ block: 'nearest' });
  element.click();
  return true;
}, selector, name), name || selector);
const fill = (app, selector, value, index = 0) => where(app, call((selector, value, index) => {
  const input = [...document.querySelectorAll(selector)].filter(node=>!node.closest("[inert]"))[index];
  if (!input || input.disabled) return false;
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set;
  setter.call(input, value);
  input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  return true;
}, selector, value, index), selector);
const textAt = (app, selector, name) => where(app, call((selector, name) => [...document.querySelectorAll(selector)]
  .some(node => node.textContent.includes(name) && node.getClientRects().length), selector, name), name);
const nav = (app, name) => click(app, '.nav-button', name);
const dialog = '.modal-panel[role="dialog"]';
const closeDialog = app => key(app, 'Escape', 'Escape', 27);

async function key(app, key, code, vk, modifiers = 0) {
  for (const type of ['keyDown', 'keyUp']) {
    await app.browser.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, modifiers });
  }
}

async function preview(app, name) {
  if (!previews) return;
  fs.mkdirSync(previews, { recursive: true });
  const { data } = await app.browser.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.writeFileSync(path.join(previews, name), Buffer.from(data, 'base64'));
}

async function selectSetting(app, label, value) {
  if (label==='启动默认页面') {
    await click(app,'[aria-label="启动默认页面"]');
    await click(app,'.picker-item','随手记');
    await where(app,call(async value=>(await electronAPI.settings.get()).default_page===value,value),label);
    return;
  }
  await click(app,'[aria-label="快捷外观"]');
  if (label==='强调色') await click(app,'.accent-choices [data-color="'+value+'"]');
  else await click(app,'.appearance-popover button','清晰');
  await click(app,'[aria-label="关闭外观"]');
  await where(app,call(async(label,value)=>(await electronAPI.settings.get())[label==='强调色'?'accent_color':'font_size']===value,label,value),label);

}

async function search(app, value, keyboard = false) {
  if (keyboard) await key(app, 'k', 'KeyK', 75, 2);
  else {
    await fill(app, '.hero-search input', value);
    await click(app, '.hero-search button');
  }
  if (keyboard) await fill(app, '.palette-input input', value);
  await textAt(app, '.search-result', value);
  await click(app, '.search-result', value);
}

async function run() {
  const oldFixture = path.resolve('.test_userdata/workbench.db');
  if (fs.existsSync(oldFixture)) {
    const legacy = path.join(root, 'legacy');
    fs.mkdirSync(legacy);
    const bytes = fs.readFileSync(oldFixture);
    fs.writeFileSync(path.join(legacy, 'workbench.db'), bytes);
    const old = await start(legacy, 1);
    try {
      const names = fs.readdirSync(path.join(legacy, 'backups'));
      const snapshot = names.find(name => name.startsWith('workbench_pre_upgrade_'));
      assert(snapshot && fs.readFileSync(path.join(legacy, 'backups', snapshot)).equals(bytes));
      await where(old, '!!document.querySelector(".app-shell")', '旧库可启动');
      console.log('✓ 实际旧版测试库升级，快照逐字节一致');
    } finally {
      await old.stop();
    }
  }

  const data = path.join(root, 'profile');
  let app = await start(data, 1.25);
  try {
    assert.equal(await evaluate(app.main, 'process.mainModule.require("electron").app.getVersion()'), packageVersion);
    assert.equal(await app.render('devicePixelRatio'), 1.25);
    await app.browser.send('Network.enable');
    await app.browser.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await app.browser.send('Page.reload');
    await where(app, 'document.querySelector(".wallpaper-stage img")?.naturalWidth > 0', '断网启动及风景图');
    await preview(app, 'workbench-dashboard.png');

    const task = '验收任务 甲';
    await fill(app, '.inline-task input', task);
    await click(app, '.inline-task button');
    await textAt(app, '.dashboard-task-title', task);
    await click(app, '.dashboard-task:has(.dashboard-task-title) .task-check[aria-label="完成 验收任务 甲"]');
    await where(app, call(async title => (await electronAPI.tasks.getAll()).some(task => task.title === title && task.completed_at), task), '完成时间已持久化');
    await search(app, task);
    await where(app, call(title => document.querySelector('.form-dialog[role=dialog] input[type="text"]')?.value === title, task), '首页搜索直达任务');
    await closeDialog(app);
    await where(app, `!document.querySelector('${dialog}')`, '编辑弹窗可用 Esc 关闭');
    await search(app, task, true);
    await click(app,'.form-dialog [aria-label="任务状态"]');
    await click(app,'.picker-item','待办 (Todo)');
    await click(app, '.form-dialog[role=dialog] button[type=submit]');
    await where(app, call(async title => (await electronAPI.tasks.getAll()).some(task =>
      task.title === title && task.status === 'todo' && !task.completed_at), task), '编辑任务状态清除完成时间');
    const taskCard = await app.render(call(title => {
      const label = [...document.querySelectorAll('.tasks-page h3')].find(node => node.textContent.includes(title));
      let parent = label?.parentElement;
      while (parent && !parent.querySelector('[title="移入回收站"]')) parent = parent.parentElement;
      if (!parent) return false;
      parent.id = 'verification-task';
      return true;
    }, task));
    assert(taskCard, '可定位任务卡片');
    await click(app, '#verification-task [title="移入回收站"]');
    await click(app, '.tasks-page button[aria-pressed]', '回收站');
    await textAt(app, '.tasks-page h3', task);
    await click(app, '.tasks-page [title="恢复任务"]');
    await where(app, call(async title => (await electronAPI.tasks.getAll({ includeDeleted: true }))
      .some(task => task.title === title && !task.is_deleted), task), '任务回收站恢复');
    console.log('✓ 今日任务、完成时间、搜索直达及任务回收站');

    const note = '验收笔记 乙';
    await nav(app, '随手记');
    await click(app, '.notes-page .page-heading button');
    await fill(app, '#note-title', note);
    await fill(app, 'textarea[aria-label="笔记内容"]', '- [ ] 验收清单');
    await nav(app, '任务与项目');
    await where(app, '!!document.querySelector(".tasks-page")', '笔记保存后切页');
    await where(app, call(async title => (await electronAPI.notes.getAll()).some(note =>
      note.title === title && note.content === '- [ ] 验收清单'), note), '快速切页后笔记内容');
    await search(app, note, true);
    await where(app, call(title => document.querySelector('#note-title')?.value === title, note), '键盘搜索直达笔记');
    await click(app, '.note-checklist input');
    await click(app, '.note-toolbar [aria-label="归档笔记"]');
    await where(app, '!document.querySelector("#note-title")', '归档完成并退出编辑器');
    await click(app, '.notes-filters .tab-bar button', '归档');
    await click(app, '.note-entry', note);
    await where(app, 'document.querySelector("textarea[aria-label=笔记内容]")?.value.startsWith("- [x]")', '归档和清单状态');
    await search(app, note, true);
    await textAt(app, '.notes-filters button[aria-pressed=true]', '归档');
    await click(app, '.note-toolbar [aria-label="删除笔记"]');
    await click(app, '.confirm-dialog .button.danger');
    await where(app, '!document.querySelector(".confirm-dialog")', '删除确认完成');
    await click(app, '.notes-filters .tab-bar button', '回收站');
    await click(app, '.note-row [title="恢复笔记"]');
    await where(app, '!document.querySelector(".note-row [title=恢复笔记]")', '笔记恢复成功');
    await click(app, '.notes-filters .tab-bar button', '归档');
    await click(app, '.note-entry', note);
    await click(app, '.note-fields button', '转为任务');
    await click(app, 'form button[type="submit"]', '创建任务');
    await where(app, call(async title => {
      const saved = (await electronAPI.notes.getAll({ includeArchived: true })).find(note => note.title === title);
      return saved?.is_archived && (await electronAPI.tasks.getAll()).some(task =>
        task.source_note_id === saved.id && task.description === '- [x] 验收清单');
    }, note), '归档笔记恢复和转任务来源');
    console.log('✓ 笔记快速切页、归档、清单勾选、回收站和转任务');

    await key(app, 'n', 'KeyN', 78, 2);
    await fill(app, '.capture-dialog textarea', '验收快速记录');
    await key(app, 'Enter', 'Enter', 13, 2);
    await where(app, 'electronAPI.notes.getAll().then(rows => rows.some(note => note.title === "验收快速记录"))', 'Ctrl+N 和 Ctrl+Enter');
    await nav(app, '家人与纪念日');
    await click(app, '.family-page .page-heading button');
    await fill(app, '.form-dialog[role=dialog] input[type="text"]', '验收纪念日 丙');
    await click(app, '.form-dialog[role=dialog] button[type="submit"]');
    await textAt(app, '.family-page h3', '验收纪念日 丙');
    await search(app, '验收纪念日 丙', true);
    await where(app, 'document.querySelector(".form-dialog[role=dialog] input[type=text]")?.value === "验收纪念日 丙"', '搜索直达纪念日');
    await closeDialog(app);
    await evaluate(app.main, mainCall(() => {
      const { Tray } = process.mainModule.require('electron');
      globalThis.reminderCalls = [];
      Tray.prototype.displayBalloon = function (notice) { globalThis.reminderCalls.push(notice.content); };
    }));
    await app.render(`(async () => {
      const now = new Date();
      await electronAPI.family.create({ name: '验收托盘提醒', relationship: '本人', calendar_type: 'solar',
        month: now.getMonth() + 1, day: now.getDate(), is_anniversary: 1, remind_days: [0], repeat_yearly: 1 });
    })()`);
    await waitFor(() => evaluate(app.main, 'globalThis.reminderCalls.some(text => text.includes("验收托盘提醒"))'), '纪念日调度通知');
    await evaluate(app.main, 'process.mainModule.require("electron").powerMonitor.emit("resume")');
    await sleep(100);
    assert.equal(await evaluate(app.main, 'globalThis.reminderCalls.filter(text => text.includes("验收托盘提醒")).length'), 1);
    console.log('✓ 快捷记录与家人纪念日录入、搜索');

    await nav(app, 'AI 控制台');
    await click(app, '.ai-console-page .page-heading button');
    await fill(app, '.form-dialog[role=dialog] input[type="text"]', '验收服务商 丁');
    await click(app, '.form-dialog[role=dialog] button[type="submit"]');
    await textAt(app, '.ai-console-page h3', '验收服务商 丁');
    await search(app, '验收服务商 丁', true);
    await where(app, 'document.querySelector(".form-dialog[role=dialog] input[type=text]")?.value === "验收服务商 丁"', '搜索直达 AI 服务商');
    await closeDialog(app);
    const id = await app.render('electronAPI.ai.getAll().then(rows => rows.find(row => row.name === "验收服务商 丁").id)');
    const quotaCard = await app.render(call(() => {
      let card = [...document.querySelectorAll('.ai-console-page h3')]
        .find(node => node.textContent.includes('验收服务商 丁'));
      while (card && !card.textContent.includes('5小时周期额度')) card = card.parentElement;
      if (!card) return false;
      card.id = 'verified-ai-quota';
      return true;
    }));
    assert(quotaCard);
    await app.render(call(async id => {
      await electronAPI.ai.recordUsage(id);
      await electronAPI.ai.start5hCountdown(id, .0008);
      window.dispatchEvent(new Event('focus'));
    }, id));
    await textAt(app, '#verified-ai-quota', '后恢复');
    await where(app, 'document.querySelector("#verified-ai-quota")?.textContent.includes("额度可用") && !document.querySelector("#verified-ai-quota")?.textContent.includes("后恢复")', 'AI 界面到期自动刷新');
    assert(await app.render(call(async id => (await electronAPI.ai.getAll()).some(p => p.id === id && p.used_5h === 0 && !p.reset_5h_at), id)));
    await app.render(call(async id => {
      await electronAPI.ai.update(id, { used_5h: 3, used_weekly: 4,
        reset_5h_at: new Date(0).toISOString(), reset_weekly_at: new Date(0).toISOString() });
      return electronAPI.ai.recordUsage(id);
    }, id));
    const provider = await app.render(call(async id => (await electronAPI.ai.getAll()).find(p => p.id === id), id));
    assert.equal(provider.used_5h, 1);
    assert.equal(provider.used_weekly, 1);
    console.log('✓ AI 服务商录入、到期重置与跨周期计数');

    await nav(app, '个人资料');
    const previousLinks = await app.render('electronAPI.profile.get().then(profile => profile.links.length)');
    await fill(app, '.profile-page .settings-grid input', '验收用户');
    await click(app, '.profile-page .settings-card button', '添加链接');
    await fill(app, `input[aria-label="链接 ${previousLinks + 1} 名称"]`, '验收快捷链接');
    await fill(app, `input[aria-label="链接 ${previousLinks + 1} 网址"]`, 'https://workbench-verification.invalid');
    await click(app, '.profile-page button[type="submit"]');
    await textAt(app, '.profile-name strong', '验收用户');
    assert.equal(await app.render('electronAPI.profile.get().then(profile => profile.links.length)'), previousLinks + 1);
    await evaluate(app.main, mainCall(() => {
      process.mainModule.require('electron').shell.openExternal = async url => { globalThis.verifiedExternalUrl = url; };
    }));
    await click(app, '[aria-label="已保存的快捷链接"] button', '验收快捷链接');
    await waitFor(() => evaluate(app.main, 'globalThis.verifiedExternalUrl === "https://workbench-verification.invalid/"'), '常用网站调用默认浏览器');
    console.log('✓ 个人资料保存与快捷链接调用');

    await nav(app, '设置与备份');
    await selectSetting(app, '强调色', 'green');
    await where(app, 'document.querySelector(".app-shell").dataset.accent === "green"', '强调色即时更新');
    await selectSetting(app, '界面字号', 'large');
    await where(app, 'getComputedStyle(document.querySelector(".app-shell")).fontSize === "17px"', '实际字号即时更新');
    const backup = path.join(root, 'desktop-backup.db');
    await evaluate(app.main, mainCall(backup => {
      const { dialog } = process.mainModule.require('electron');
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: backup });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [backup] });
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
    }, backup));
    await click(app, '.settings-page .setting-actions button', '仅导出数据库');
    await waitFor(() => fs.existsSync(backup), '从设置页导出备份');
    await textAt(app, '.toast-stack', '已导出备份');
    await selectSetting(app, '强调色', 'teal');
    await click(app, '.settings-page .setting-actions button', '恢复备份');
    await where(app, 'document.querySelector(".app-shell").dataset.accent === "green"', '恢复后设置立即刷新');
    assert(fs.readdirSync(path.join(data, 'backups')).some(name => name.startsWith('workbench_pre_restore_')));
    await selectSetting(app, '启动默认页面', 'notes');
    console.log('✓ 外观立即生效、设置页导入导出以及恢复前快照');

    await evaluate(app.main, mainCall(() => {
      process.mainModule.require('electron').BrowserWindow.getAllWindows()[0].setSize(980, 640);
    }));
    const size = await waitFor(() => app.render('innerWidth <= 980 && [innerWidth, innerHeight, devicePixelRatio]'), '最小窗口尺寸');
    assert.equal(size[2], 1.25);
    for (const name of ['今日总览', '任务与项目', '随手记', '家人与纪念日', 'AI 控制台', '记账本', '个人资料', '设置与备份']) {
      await nav(app, name);
      await where(app, call(name => document.querySelector('.nav-button[aria-current=page]')?.textContent.startsWith(name), name), name);
      assert(await app.render('document.querySelector(".app-main").scrollWidth <= document.querySelector(".app-main").clientWidth + 2'), `${name}横向溢出`);
    }
    await app.render('document.querySelectorAll(".toast-stack button").forEach(button => button.click())');
    await preview(app, 'workbench-settings-125.png');
    console.log(`✓ 125% 缩放最小窗口 ${size[0]} × ${size[1]}，八页布局`);

    await app.render('electronAPI.settings.update({close_to_tray:true})');
    await sleep(100);
    await app.render(`(() => {
      window.closeSaves = [];
      window.removeCloseTest = electronAPI.system.onBeforeClose(() => new Promise(resolve => window.closeSaves.push(resolve)));
    })()`);
    await evaluate(app.main, mainCall(() => {
      const electron = process.mainModule.require('electron');
      globalThis.realCloseWarning = electron.dialog.showMessageBox;
      electron.dialog.showMessageBox = async () => { globalThis.closeTimedOut = true; return {response:0}; };
      electron.BrowserWindow.getAllWindows()[0].close();
    }));
    await where(app, 'window.closeSaves.length === 1', 'each draft saver handles the first close');
    await waitFor(() => evaluate(app.main, 'globalThis.closeTimedOut === true'), 'first close times out', 6500);
    await evaluate(app.main, mainCall(() => process.mainModule.require('electron').BrowserWindow.getAllWindows()[0].close()));
    await where(app, 'window.closeSaves.length === 2', 'retry has its own close request');
    await app.render('window.closeSaves[0](true)');
    await sleep(100);
    assert(await evaluate(app.main, 'process.mainModule.require("electron").BrowserWindow.getAllWindows()[0].isVisible()'),
      'a late save for a previous close cannot hide the current editor');
    await app.render('window.closeSaves[1](false);window.removeCloseTest()');
    await evaluate(app.main, 'process.mainModule.require("electron").dialog.showMessageBox=globalThis.realCloseWarning;true');
    await sleep(100);
    await evaluate(app.main, mainCall(() => process.mainModule.require('electron').BrowserWindow.getAllWindows()[0].close()));
    await waitFor(() => evaluate(app.main, mainCall(() =>
      !process.mainModule.require('electron').BrowserWindow.getAllWindows()[0].isVisible())), '关闭窗口后驻留托盘');
    const duplicate = spawn(executable, [], { cwd: release, env: app.env, windowsHide: true, stdio: 'ignore' });
    await waitFor(() => evaluate(app.main, mainCall(() =>
      process.mainModule.require('electron').BrowserWindow.getAllWindows()[0].isVisible())), '再次启动唤醒既有窗口');
    await waitFor(() => duplicate.exitCode !== null, '第二个实例正常退出');
    assert.equal(duplicate.exitCode, 0);
    console.log('✓ Windows 托盘驻留与单实例唤醒');

    await nav(app, '随手记');
    await click(app, '.notes-page .page-heading button');
    await fill(app, '#note-title', '退出前保存验收');
    await evaluate(app.main, mainCall(data => {
      const fs = process.mainModule.require('fs');
      const destination = process.mainModule.require('path').join(data, 'workbench.db');
      globalThis.restoreRename = fs.renameSync;
      fs.renameSync = (from, to) => {
        if (to === destination) throw new Error('验收模拟磁盘写入失败');
        return globalThis.restoreRename(from, to);
      };
    }, data));
    await fill(app, 'textarea[aria-label="笔记内容"]', '保存失败时保留的内容');
    await nav(app, '任务与项目');
    await textAt(app, '.note-toolbar', '保存失败');
    assert(await app.render('!!document.querySelector(".notes-page")'), '失败后留在笔记页');
    await evaluate(app.main, mainCall(() => { process.mainModule.require('fs').renameSync = globalThis.restoreRename; }));
    await click(app, '.note-toolbar button', '重试保存');
    await textAt(app, '.note-toolbar', '已保存');
    await fill(app, 'textarea[aria-label="笔记内容"]', '正常退出时写入的最新内容');
    await evaluate(app.main, mainCall(() => {
      setTimeout(() => process.mainModule.require('electron').app.quit(), 150);
      return true;
    }));
    // Node may wait for an attached inspector after Electron has closed its windows.
    app.main.close();
    app.browser.close();
    try {
      await waitFor(() => app.child.exitCode !== null, '保存完笔记后退出');
    } catch (error) {
      throw new Error(`${error.message}\n${app.output().slice(-2500)}`);
    }
    assert.equal(app.child.exitCode, 0);
    await app.stop();

    app = await start(data, 1.25);
    await where(app, '!!document.querySelector(".notes-page")', '重启打开配置的默认页');
    await where(app, 'electronAPI.notes.getAll().then(rows => rows.some(note => note.title === "退出前保存验收" && note.content === "正常退出时写入的最新内容"))', '关闭前笔记已落盘');
    console.log('✓ 保存失败提示和重试、退出前保存、重启默认页');
    await evaluate(app.main, mainCall(() => {
      const app=process.mainModule.require('electron').app;
      app.getLoginItemSettings=app.setLoginItemSettings=()=>{throw Error('隔离模式不应访问登录项');};
    }));
    await app.render('electronAPI.settings.update({launch_at_startup:true,startup_silent_to_tray:true,minimize_to_tray:true})');
    await app.stop(); app=await start(data,1,['--autostart']);
    assert.equal(await evaluate(app.main,'process.mainModule.require("electron").BrowserWindow.getAllWindows()[0].isVisible()'),false);
    const wake=spawn(executable,[],{cwd:release,env:app.env,windowsHide:true,stdio:'ignore'});
    await waitFor(()=>wake.exitCode!==null,'兼容宿主再次启动');
    await waitFor(()=>evaluate(app.main,'process.mainModule.require("electron").BrowserWindow.getAllWindows()[0].isVisible()'),'兼容宿主静默唤醒');
    const image=path.resolve('src/assets/alpine-lake.png');
    async function importBackground(file) {
      await evaluate(app.main,mainCall(file=>{
        process.mainModule.require('electron').dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});
      },file));
      await click(app,'[aria-label="快捷外观"]');await click(app,'.appearance-popover button','导入图片或视频');
      await click(app,'.wallpaper-crop-dialog[role="dialog"] button','应用裁切');
      await where(app,call(ext=>document.querySelector('.wallpaper-art :is(img,video)')?.currentSrc.endsWith(ext),path.extname(file)),'兼容宿主媒体加载');
      await click(app,'[aria-label="关闭外观"]');
    }
    await importBackground(image);
    await where(app,'document.querySelector(".wallpaper-art img").naturalWidth>0 && document.querySelector(".wallpaper-art img").currentSrc.startsWith("workbench-media:")','本地协议解码图片');
    if(process.argv[4]){
      const media=path.join(root,'sample.mp4');
      execFileSync(process.argv[4],['-loglevel','error','-f','lavfi','-i','testsrc2=size=192x128:rate=12','-t','1.2','-c:v','libx264','-y',media],{windowsHide:true});
      await importBackground(media);
      await where(app,'document.querySelector("video")?.currentTime>0','兼容宿主视频播放');
      await evaluate(app.main,'process.mainModule.require("electron").BrowserWindow.getAllWindows()[0].hide()');
      await where(app,'document.querySelector("video").paused','兼容宿主视频隐藏暂停');
      await evaluate(app.main,'process.mainModule.require("electron").BrowserWindow.getAllWindows()[0].show()');
      await where(app,'!document.querySelector("video").paused','兼容宿主视频恢复');
      await app.stop();app=await start(data,1);
      await where(app,'document.querySelector("video")?.currentTime>0','兼容宿主重启保留视频');
      const archive=path.join(root,'完整.workbench.zip');
      await evaluate(app.main,mainCall(p=>{process.mainModule.require('electron').dialog.showSaveDialog=async()=>({canceled:false,filePath:p});},archive));
      await nav(app,'设置与备份');await click(app,'.settings-page button','导出完整备份');
      await waitFor(()=>fs.existsSync(archive),'兼容版完整备份');
      const destination=path.join(root,'bundle-transfer');
      await app.stop();app=await start(destination,1);
      await evaluate(app.main,mainCall(p=>{const d=process.mainModule.require('electron').dialog;d.showOpenDialog=async()=>({canceled:false,filePaths:[p]});d.showMessageBox=async()=>({response:1});},archive));
      await nav(app,'设置与备份');await click(app,'.settings-page button','恢复备份');
      await where(app,'document.querySelector("video")?.currentTime>0','兼容版完整备份恢复视频');
      const imported=await app.render('electronAPI.settings.get().then(s=>s.wallpaper)');
      assert.deepEqual(fs.readFileSync(path.join(destination,'backgrounds',imported)),fs.readFileSync(media));
      assert.equal(await app.render('electronAPI.profile.get().then(p=>p.nickname)'),'验收用户');
      console.log('✓ 打包的 Electron 完整备份助手、空目录恢复、视频与个人资料一致');

    }
    console.log('✓ Electron 隔离自启动、静默托盘唤醒与离线本地媒体');
  } finally {
    await app.stop();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  const target = fs.realpathSync(root);
  if (path.dirname(target) === tempRoot && path.basename(target).startsWith('workbench-desktop-')) {
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
  }
});
