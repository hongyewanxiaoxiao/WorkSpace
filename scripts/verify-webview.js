// Windows x64 integration checks. Both the host profile and all records live under a temporary directory.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  net = require('node:net');
const { spawn, execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const { sleep, waitFor, connect, evaluate } = require('./desktop-driver');
const { contrast, motion, transitionTiming, presets } = require('./verify-glass');
const exec = promisify(execFile);
const host = path.resolve('release/webview2-x64/我的工作台.exe'),
  ffmpeg = process.argv[2] || 'ffmpeg';
const output = process.argv[3] && path.resolve(process.argv[3]);
const tmp = fs.realpathSync(path.resolve('release')),
  root = fs.mkdtempSync(path.join(tmp, '.verify-glass-')),
  data = path.join(root, 'profile');
const pages = [
  '今日总览',
  '任务与项目',
  '随手记',
  '记账本',
  '家人与纪念日',
  'AI 控制台',
  '个人资料',
  '设置与备份',
];
const call = (fn, ...args) => '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
async function port() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}
async function native(pid, action, ...values) {
  return (
    await exec(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        path.join(__dirname, 'verify-window.ps1'),
        pid.toString(),
        action,
        ...values,
      ],
      { windowsHide: true, timeout: 20000 }
    )
  ).stdout.trim();
}
async function start(extra = []) {
  const p = await port(),
    child = spawn(host, ['--data-dir=' + data, '--test-port=' + p, ...extra], {
      // Test the interactive GUI exactly as Explorer starts it. The app controls its own silent mode.
      windowsHide: false,
      stdio: 'ignore',
    });
  let client;
  try {
    const page = await waitFor(
      async () => {
        const r = await fetch('http://127.0.0.1:' + p + '/json/list', { signal: AbortSignal.timeout(700) });
        return (await r.json()).find((x) => x.url === 'https://workbench.invalid/index.html');
      },
      '本机 WebView2',
      20000
    );
    client = await connect(page.webSocketDebuggerUrl);
    const br = await connect(
      (await (await fetch('http://127.0.0.1:' + p + '/json/version')).json()).webSocketDebuggerUrl
    );
    const gpu = await br.send('SystemInfo.getInfo');
    br.close();
    const run = (fn, ...args) => evaluate(client, call(fn, ...args));
    const wait = (fn, ...args) => waitFor(() => run(fn, ...args), fn.toString().slice(0, 165), 13000);
    await wait(() => !!document.querySelector('.page-container') && window.electronAPI);
    assert.equal(
      path.resolve(await run(async () => (await electronAPI.settings.get()).data_directory)),
      data
    );
    const click = (selector, label = '') =>
      wait(
        (s, n) => {
          const el = [...document.querySelectorAll(s)].find(
            (e) =>
              !e.disabled &&
              !e.closest('[inert]') &&
              e.getClientRects().length &&
              (!n || e.textContent.trim() === n)
          );
          if (!el) return false;
          el.click();
          return true;
        },
        selector,
        label
      );
    const nav = async (label) => {
      await wait((n) => {
        const b = [...document.querySelectorAll('.nav-button')].find(
          (e) => e.querySelector('span').textContent === n
        );
        if (!b) return false;
        b.click();
        return true;
      }, label);
      await wait(
        (n) => document.querySelector('.nav-button[aria-current=page] span')?.textContent === n,
        label
      );
    };
    const shot = async (name) => {
      if (output) {
        fs.mkdirSync(output, { recursive: true });
        const r = await client.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(r.data, 'base64'));
      }
    };
    return {
      child,
      client,
      run,
      wait,
      click,
      nav,
      shot,
      gpu: gpu.gpu,
      stop: async () => {
        client.close();
        if (child.exitCode === null && child.signalCode === null) {
          try {
            await native(child.pid, 'close');
            await waitFor(() => child.exitCode !== null, '正常退出', 4000);
          } catch {
            if (child.exitCode === null) child.kill();
          }
        }
        await waitFor(() => child.exitCode !== null || child.signalCode !== null, '关闭隔离进程');
      },
    };
  } catch (e) {
    client?.close();
    child.kill();
    throw e;
  }
}
function fixture(ext) {
  const file = path.join(root, '背景.' + ext);
  const args = ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=192x128:rate=12'];
  if (['mp4', 'webm'].includes(ext))
    args.push('-t', '1.4', '-c:v', ext === 'mp4' ? 'libx264' : 'libvpx-vp9', '-pix_fmt', 'yuv420p');
  else if (ext === 'gif') args.push('-t', '0.5');
  else if (ext === 'webp') args.push('-t', '0.5', '-c:v', 'libwebp_anim');
  else args.push('-frames:v', '1');
  execFileSync(ffmpeg, [...args, '-y', file], { windowsHide: true });
  if (ext === 'mp4') {
    const atom = Buffer.alloc(4 * 1024 * 1024);
    atom.writeUInt32BE(atom.length);
    atom.write('free', 4);
    fs.appendFileSync(file, atom);
  }
  return file;
}
async function choose(app, file) {
  const old = await app.run(async () => (await electronAPI.settings.get()).wallpaper);
  await app.click('[aria-label="快捷外观"]');
  await app.click('.appearance-popover button', '导入图片或视频');
  await native(app.child.pid, 'file', file);
  await app.click('.wallpaper-crop-dialog[role="dialog"] button', '应用裁切');
  const ext = path.extname(file),
    name = await app.wait(
      async (ext, old) => {
        const s = await electronAPI.settings.get();
        return s.wallpaper !== old && s.wallpaper.endsWith(ext) && s.wallpaper;
      },
      ext,
      old
    );
  await app.wait((name) => {
    const media = document.querySelector('.wallpaper-art :is(img,video,canvas)');
    return (
      media &&
      (media.tagName === 'VIDEO'
        ? media.readyState >= 2
        : media.tagName === 'CANVAS'
          ? media.dataset.frame !== undefined
          : media.naturalWidth > 0) &&
      new URL(media.currentSrc || media.dataset.mediaSrc).pathname === '/' + name
    );
  }, name);
  assert.equal(fs.statSync(file).size, fs.statSync(path.join(data, 'backgrounds', name)).size);
  await closeAppearance(app);
  return name;
}
async function closeAppearance(app) {
  await app.click('[aria-label="关闭外观"]');
  await app.wait(() => !document.querySelector('[role=dialog].appearance-popover'));
}
async function theme(app, t) {
  await app.click('[aria-label="快捷外观"]');
  await app.click('.appearance-popover .tab-bar button', t);
  await app.wait(
    async (value) => (await electronAPI.settings.get()).theme === value,
    { 浅色: 'light', 深色: 'dark', 跟随系统: 'system' }[t]
  );
  await closeAppearance(app);
}
async function setValue(app, selector, value) {
  await app.wait(
    (s, v) => {
      const e = [...document.querySelectorAll(s)].find((n) => !n.closest('[inert]'));
      if (!e) return false;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, v);
      e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      return true;
    },
    selector,
    value
  );
}
async function run() {
  let app = await start();
  const report = {};
  try {
    await app.client.send('Page.bringToFront');
    assert.equal(await native(app.child.pid, 'visible'), 'True', '帧率采样需要可见的桌面窗口');
    report.gpu = { devices: app.gpu.devices.map((x) => x.deviceString), features: app.gpu.featureStatus };
    await app.wait(() => document.querySelector('.wallpaper-stage img')?.naturalWidth > 0);
    for (const [k, t] of [
      ['light', '浅色'],
      ['dark', '深色'],
    ]) {
      await theme(app, t);
      for (const [i, label] of pages.entries()) {
        await app.nav(label);
        await sleep(200);
        assert(
          await app.run(
            () => document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth + 1
          )
        );
        assert.equal(await app.run(() => getComputedStyle(document.documentElement).colorScheme), k);
        await app.shot(k + '-' + (i + 1));
      }
    }
    await theme(app, '跟随系统');
    for (const v of ['light', 'dark']) {
      await app.client.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-color-scheme', value: v }],
      });
      await app.wait((v) => document.documentElement.dataset.theme === v, v);
    }
    await app.nav('今日总览');
    await app.click('[aria-label="快捷外观"]');
    await setValue(app, '.appearance-popover input[type=range]', '71');
    await app.wait(
      async () =>
        (await electronAPI.settings.get()).wallpaper_visibility === 71 &&
        document.querySelector('.wallpaper-stage').style.getPropertyValue('--wall-opacity') === '0.71'
    );
    await closeAppearance(app);
    const timing = await app.run(async () => {
      const button = document.querySelector('.nav-button'),
        times = [],
        start = performance.now();
      await new Promise((resolve) => {
        let last;
        function tick(t) {
          if (last) times.push(t - last);
          last = t;
          if (times.length === 18 || times.length === 50)
            button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
          if (times.length === 30 || times.length === 56)
            button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
          if (t - start < 1400) requestAnimationFrame(tick);
          else resolve();
        }
        requestAnimationFrame(tick);
      });
      times.sort((a, b) => a - b);
      return {
        frames: times.length,
        medianMs: times[Math.floor(times.length / 2)],
        p95Ms: times[Math.floor(times.length * 0.95)],
        maxMs: times[times.length - 1],
      };
    });
    report.frameTiming = timing;
    report.transitionTiming = await transitionTiming(app);
    assert.equal(report.transitionTiming.actions,6);
    console.log('✓ 八页双主题、系统切换、外观实时预览与实际帧间隔', JSON.stringify(timing));
    await app.click('.dashboard-ledger button', '记一笔');
    await app.wait(() => !!document.querySelector('.ledger-dialog[role=dialog]'));
    if (await app.run(() => !!document.querySelector('[role=dialog] input[name=accountName]'))) {
      await setValue(app, '[role=dialog] input[name=accountName]', '验收初始账户');
      await setValue(app, '[role=dialog] input[name=opening]', '500');
      await app.click('[role=dialog] button[type=submit]');
      await app.wait(async () => (await electronAPI.ledger.get()).accounts.some(a => a.name === '验收初始账户'));
      await app.click('.ledger-page .page-heading .primary', '记一笔');
      await app.wait(() => !!document.querySelector('[role=dialog] input[name=amount]'));
    }
    await setValue(app, '[role=dialog] input[name=amount]', '12.34');
    await setValue(app, '[role=dialog] input[name=merchant]', '验收山茶');
    await app.click('[role=dialog] button[type=submit]');
    await app.wait(async () =>
      (await electronAPI.ledger.get()).entries.some(
        (e) => e.merchant === '验收山茶' && e.amount_cents === 1234
      )
    );
    await app.click('[aria-label="隐藏金额"]');
    await app.wait(() => document.querySelector('.ledger-overview').textContent.includes('****'));
    await app.nav('今日总览');
    assert((await app.run(() => document.querySelector('.dashboard-ledger').textContent)).includes('****'));
    await app.client.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'k',
      code: 'KeyK',
      windowsVirtualKeyCode: 75,
      modifiers: 2,
    });
    await setValue(app, '.palette-input input', '验收山茶');
    await app.click('.search-result');
    await app.wait(() => document.querySelector('[role=dialog] input[name=merchant]')?.value === '验收山茶');
    assert.equal(
      await app.run(() => document.querySelector('[role=dialog] input[name=amount]').type),
      'password'
    );
    await app.click('[role=dialog] button', '取消');
    await app.click('.ledger-toolbar button', '统计与预算');
    await app.click('.ledger-panel button', '设置预算');
    await setValue(app, '[role=dialog] input[name=budget]', '1000');
    await app.click('[role=dialog] button[type=submit]');
    await app.wait(() => !!document.querySelector('.budget-line'));
    await app.shot('ledger-insights');
    console.log('✓ 首页记账、隐私同步、搜索直达、预算与三类图表');
    await app.click('.ledger-toolbar button', '资金账户');
    const sampleKinds = {
      微信零钱: 'wechat',
      微信零钱通: 'wechat',
      支付宝余额: 'alipay',
      余额宝: 'alipay',
      花呗: 'credit',
      工商银行储蓄卡: 'debit',
      建设银行储蓄卡: 'debit',
      招商银行储蓄卡: 'debit',
      农业银行储蓄卡: 'debit',
      中国银行储蓄卡: 'debit',
      交通银行储蓄卡: 'debit',
      邮储银行储蓄卡: 'debit',
      信用卡: 'credit',
      现金: 'cash',
      自定义账户: 'other',
    };
    for (const [name, kind] of Object.entries(sampleKinds)) {
      await app.click('.ledger-toolbar button', '新建账户');
      await app.click('[role=dialog] [data-field=template]');
      await app.click('.picker-item',name);
      await setValue(app, '[role=dialog] [name=accountName]', '验收' + name);
      await setValue(app, '[role=dialog] [name=opening]', '25.36');
      await app.click('[role=dialog] button[type=submit]');
      await app.wait(
        async (n, k) =>
          (await electronAPI.ledger.get()).accounts.some(
            (a) =>
              a.name === '验收' + n && a.kind === k && a.balance_cents === (k === 'credit' ? -2536 : 2536)
          ),
        name,
        kind
      );
    }
    await app.click('.ledger-toolbar button', '流水明细');
    await app.click('.ledger-page .page-heading .primary', '记一笔');
    await app.click('[role=dialog] .tab-bar button', '转账');
    const pair = await app.run(async () => {
      const b = await electronAPI.ledger.get();
      return ['验收现金', '验收信用卡'].map((n) => b.accounts.find((a) => a.name === n).id);
    });
    await app.click('[role=dialog] [data-field=account]');
    await app.click('.picker-item','验收现金');
    await app.click('[role=dialog] [data-field=destination]');
    await app.click('.picker-item','验收信用卡');
    await setValue(app, '[role=dialog] [name=amount]', '2.11');
    await setValue(app, '[role=dialog] [name=merchant]', '验收还款');
    await app.click('[role=dialog] button[type=submit]');
    const balance = async (n) =>
      app.wait(
        async (n, id) =>
          (await electronAPI.ledger.get()).accounts.find((a) => a.id === id).balance_cents === n,
        n,
        pair[0]
      );
    await balance(2325);
    await app.wait(() => {
      const b = [...document.querySelectorAll('.ledger-record')].find((x) =>
        x.textContent.includes('验收还款')
      );
      if (b) b.click();
      return !!b;
    });
    await setValue(app, '[role=dialog] [name=amount]', '1.10');
    await app.click('[role=dialog] button[type=submit]');
    await balance(2426);
    await app.click('[aria-label="删除账单 验收还款"]');
    await app.click('[role=dialog] button', '删除账单');
    await balance(2536);
    console.log('✓ 全部 15 个账户模板与真实界面的转账、新建、编辑、删除');
    await motion(app);
    await presets(app);
    report.contrast = {};
    for (const [label, source] of [
      ['bright', 'color=white:size=240x160'],
      ['black', 'color=black:size=240x160'],
      ['busy', 'testsrc=size=240x160'],
    ]) {
      const file = path.join(root, label + '.png');
      execFileSync(
        ffmpeg,
        ['-loglevel', 'error', '-f', 'lavfi', '-i', source, '-frames:v', '1', '-y', file],
        { windowsHide: true }
      );
      await choose(app, file);
      await app.nav('今日总览');
      for (const t of ['浅色', '深色']) {
        await theme(app, t);
        await sleep(240);
        report.contrast[label + t] = await contrast(app, label + t);
      }
    }
    console.log('✓ 实际渲染像素对比度：亮、暗、花纹壁纸 × 两种主题；键盘、连点取消与减少动态');
    const size0 = fs.statSync(path.join(data, 'workbench.db')).size;
    for (const ext of ['png', 'jpg', 'avif', 'gif', 'webp', 'webm', 'mp4']) {
      const name = await choose(app, fixture(ext));
      assert.deepEqual(fs.readdirSync(path.join(data, 'backgrounds')), [name]);
      if (ext === 'gif' || ext === 'webp') {
        await app.client.send('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
        });
        await app.wait(
          () =>
            document.querySelector('.wallpaper-art canvas')?.dataset.playing === 'false' ||
            document.querySelector('.wallpaper-stage img')?.src.startsWith('data:')
        );
        const stopped = await app.run(
          () => document.querySelector('.wallpaper-art canvas')?.dataset.frame ?? 'still'
        );
        await sleep(160);
        assert.equal(
          await app.run(() => document.querySelector('.wallpaper-art canvas')?.dataset.frame ?? 'still'),
          stopped
        );
        await app.client.send('Emulation.setEmulatedMedia', { features: [] });
        await app.wait(
          () =>
            document.querySelector('.wallpaper-art canvas')?.dataset.playing === 'true' ||
            document.querySelector('.wallpaper-stage img')?.src.startsWith('https:')
        );
      }
      if (ext==='png'||ext==='gif'){
        await app.stop();app=await start();
        assert.equal(await app.run(async()=>(await electronAPI.settings.get()).wallpaper),name);
        await app.wait(n=>{const e=document.querySelector('.wallpaper-art :is(canvas,img)');
          return e && (e.dataset.mediaSrc||e.currentSrc).endsWith(n) && (e.dataset.frame!==undefined || e.naturalWidth>0);},name);
      }
      console.log('✓ 本地导入、解码与替换', ext);
    }
    const media = await app.run(async () => (await electronAPI.settings.get()).wallpaper);
    await app.wait(
      () => !document.querySelector('video')?.paused && document.querySelector('video').currentTime > 0
    );
    await native(app.child.pid, 'minimize');
    await app.wait(() => document.querySelector('video').paused);
    const frozen = await app.run(() => document.querySelector('video').currentTime);
    await sleep(300);
    assert.equal(await app.run(() => document.querySelector('video').currentTime), frozen);
    const raise = spawn(host, ['--data-dir=' + data], { windowsHide: true });
    await new Promise((r) => raise.once('exit', r));
    await app.wait(() => !document.querySelector('video').paused);
    await app.click('[aria-label="快捷外观"]');
    await app.run(() =>
      [...document.querySelectorAll('.appearance-popover label')]
        .find((e) => e.textContent.includes('轻量透明'))
        .querySelector('input')
        .click()
    );
    await app.wait(
      async () => document.querySelector('video').paused && (await electronAPI.settings.get()).lightweight
    );
    await closeAppearance(app);
    assert(
      Math.abs(fs.statSync(path.join(data, 'workbench.db')).size - size0) <= 8192,
      '媒体内容不得写入数据库'
    );
    await app.run(() =>
      electronAPI.settings.update({
        launch_at_startup: true,
        startup_silent_to_tray: true,
        minimize_to_tray: true,
      })
    );
    await app.stop();
    report.silentWindowSamples=Number(await native(0,'flash',data));
    assert(report.silentWindowSamples>0);
    app = await start(['--autostart']);
    assert.equal(await native(app.child.pid, 'visible'), 'False');
    assert.equal(await app.run(async () => (await electronAPI.settings.get()).wallpaper), media);
    await app.wait(
      () => document.querySelector('video')?.readyState >= 2 && document.querySelector('video').paused
    );
    const wake = spawn(host, ['--data-dir=' + data], { windowsHide: true });
    await new Promise((r) => wake.once('exit', r));
    await app.wait(() => document.documentElement.dataset.hostHidden === 'false');
    assert.equal(await native(app.child.pid, 'visible'), 'True');
    await app.wait(async () => (await electronAPI.settings.get()).last_backup_at);
    await app.stop();
    fs.unlinkSync(path.join(data, 'backgrounds', media));
    app = await start();
    await app.wait(() => document.querySelector('.wallpaper-stage[data-preset=lake] img')?.naturalWidth > 0);
    console.log('✓ 视频隐藏与省电暂停、重启保留、静默托盘、再次启动唤醒、文件丢失回退');
    for (const options of [
      { startup_silent_to_tray: false, minimize_to_tray: true },
      { startup_silent_to_tray: true, minimize_to_tray: false },
    ]) {
      await app.run((options) => electronAPI.settings.update(options), options);
      await app.stop();
      app = await start(['--autostart']);
      assert.equal(await native(app.child.pid, 'visible'), 'True');
    }
    if (output) fs.writeFileSync(path.join(output, 'webview-results.json'), JSON.stringify(report, null, 2));
  } finally {
    await app.stop();
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (path.dirname(fs.realpathSync(root)) === tmp && path.basename(root).startsWith('.verify-glass-'))
      await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
  });
