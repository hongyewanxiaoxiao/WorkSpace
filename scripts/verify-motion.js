const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { desktop } = require('./upgrade-driver');

async function samples(app, selector, action, text = '') {
  // Start sampling the disclosure once the page, sheet and picker have reached their open positions.
  await app.until(() => [...document.querySelectorAll('.page-transition, [role=dialog], .picker-popup')]
    .every(el => el.getAnimations().every(animation => animation.playState !== 'running')));
  return app.run(async (selector, action, text) => {
    const el = document.querySelector(selector);
    const button = [...document.querySelectorAll(action)].find(node => !text || node.textContent.trim() === text);
    if (!el || !button) throw Error(`Missing transition: ${selector} / ${action} / ${text}`);
    const rect = node => node.getBoundingClientRect();
    const sidebar = el.classList.contains('app-sidebar');
    const measure = () => {
      if (!sidebar) return { size: rect(el).height, opacity: Number(getComputedStyle(el.firstElementChild).opacity) };
      const active = rect(el.querySelector('[aria-current="page"]'));
      const indicator = el.querySelector('.glass-indicator');
      const pill = rect(indicator);
      return {
        size: rect(el).width, main: rect(document.querySelector('.app-content')).x,
        logo: rect(el.querySelector('.app-brand-icon')).x, opacity: Number(getComputedStyle(el.querySelector('h1')).opacity),
        arrow: Number(getComputedStyle(el.querySelector('.collapse-nav-open')).opacity),
        pillError: Math.max(...['width', 'height', 'x', 'y'].map(key => Math.abs(pill[key] - active[key]))),
        pillAnimations: indicator.getAnimations().length,
      };
    };
    const frames = [measure()];
    button.click();
    const start = performance.now();
    while (performance.now() - start < 300) {
      await new Promise(requestAnimationFrame);
      frames.push(measure());
    }
    return frames;
  }, selector, action, text);
}

function expectMotion(frames, from, to) {
  const sizes = frames.map(frame => frame.size);
  assert(Math.abs(sizes[0] - from) < 0.7, `unexpected starting size ${sizes[0]} / ${from}`);
  assert(Math.abs(sizes.at(-1) - to) < 0.7, `unexpected ending size ${sizes.at(-1)} / ${to}`);
  const intermediate = new Set(sizes.map(Math.round).filter(size => size > Math.min(from, to) + 1 && size < Math.max(from, to) - 1));
  assert(intermediate.size >= 3, `missing intermediate sizes ${sizes}`);
  assert(frames.some(frame => frame.opacity > 0.08 && frame.opacity < 0.92), 'missing partial opacity');
  return { from, to, intermediate: intermediate.size };
}

async function pressInPlace(app, selector) {
  const start = await app.run(selector => {
    const button = document.querySelector(selector);
    button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const { left, top, width, height } = button.getBoundingClientRect();
    const x = left + width / 2, y = top + height / 2;
    const target = document.elementFromPoint(x, y);
    return { x, y, left, top, position: getComputedStyle(button).position, hit: button.contains(target), target: target?.tagName };
  }, selector);
  assert(start.hit, `button was not under the pointer: ${selector} ${JSON.stringify(start)}`);
  const point = { x: start.x, y: start.y };
  await app.client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point, buttons: 0 });
  await app.client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
  let held;
  try {
    await app.until(selector => document.querySelector(selector)?.hasAttribute('data-press-motion'), selector);
    held = await app.run(async (selector, start) => {
      const button = document.querySelector(selector);
      const end = performance.now() + 90;
      let frames = 0, misses = 0, drift = 0, positioned = true;
      do {
        const hit = document.elementFromPoint(start.x, start.y);
        const { left, top } = button.getBoundingClientRect();
        if (!button.contains(hit)) misses++;
        drift = Math.max(drift, Math.hypot(left - start.left, top - start.top));
        positioned &&= getComputedStyle(button).position === start.position;
        frames++;
        await new Promise(requestAnimationFrame);
      } while (performance.now() < end);
      return { frames, misses, drift, positioned };
    }, selector, start);
  } finally {
    await app.client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
  }
  assert(held.misses === 0 && held.drift < 0.1 && held.positioned, `button moved during press: ${selector} ${JSON.stringify(held)}`);
  return held;
}

async function verifySidebar(app) {
  const viewport = await app.run(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio }));
  const resize = width => app.client.send('Emulation.setDeviceMetricsOverride', { width, height: 760, deviceScaleFactor: 1, mobile: false });
  await resize(1040);
  await app.until(() => document.querySelector('.app-sidebar').offsetWidth === 69);
  if (viewport.width > 1080) await app.client.send('Emulation.clearDeviceMetricsOverride');
  else await resize(1200);
  const waitForWidth = width => app.until(width => {
    const rail = document.querySelector('.app-sidebar');
    return rail.offsetWidth === width && rail.getAnimations().length === 0 && !!rail.querySelector('.glass-indicator')?.style.transform;
  }, width);
  await waitForWidth(222);
  const mousePresses = [];
  for (const [mode, width] of [['expanded', 69], ['compact', 222]]) {
    mousePresses.push({ mode, ...await pressInPlace(app, '.collapse-nav') });
    await waitForWidth(width);
  }
  const cycles = [];
  for (const [from, to] of [[222, 69], [69, 222]]) {
    const frames = await samples(app, '.app-sidebar', '.collapse-nav');
    cycles.push(expectMotion(frames, from, to));
    assert(frames.some(frame => frame.arrow > 0.08 && frame.arrow < 0.92), 'missing directional icon transition');
    assert(frames.every(frame => frame.pillError < 0.7 && frame.pillAnimations === 0), 'highlight lagged behind resize');
    assert(frames.every(frame => Math.abs((frame.main - frames[0].main) - (frame.size - from)) < 0.7), 'main layout did not follow the rail');
    const logos = frames.map(frame => frame.logo);
    assert(logos.every(x => x >= Math.min(logos[0], logos.at(-1)) - 0.1 && x <= Math.max(logos[0], logos.at(-1)) + 0.1), 'logo overshot its final position');
  }
  const reverse = await app.run(async () => {
    const rail = document.querySelector('.app-sidebar');
    const button = rail.querySelector('.collapse-nav');
    const width = () => rail.getBoundingClientRect().width;
    button.focus();
    button.click();
    const start = performance.now();
    while (width() > 175 && performance.now() - start < 210) await new Promise(requestAnimationFrame);
    const before = width();
    button.click();
    await new Promise(requestAnimationFrame);
    return { before, after: width(), focused: document.activeElement === button, controls: button.getAttribute('aria-controls') };
  });
  assert(reverse.before > 69 && reverse.before <= 175 && reverse.after > 69 && reverse.after < 222 && reverse.focused && reverse.controls === 'workbench-nav', JSON.stringify(reverse));
  await app.until(() => document.querySelector('.app-sidebar').offsetWidth === 222);
  await app.client.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.until(() => document.documentElement.dataset.reduced === 'true');
  await app.client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
  await app.client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await app.until(() => document.querySelector('.app-sidebar').offsetWidth === 69);
  assert(await app.run(() => document.querySelector('.app-sidebar').getAnimations().length === 0 && document.activeElement?.getAttribute('aria-label') === '展开导航'));
  await app.until(async () => (await electronAPI.settings.get()).sidebar_mode === 'compact');
  await app.click('[aria-label="快捷外观"]');
  await app.until(() => document.querySelector('.app-sidebar').inert);
  await app.client.send('Emulation.setEmulatedMedia', { features: [] });
  await app.until(() => document.documentElement.dataset.reduced === 'false' && !!document.querySelector('.pointer-sheen'));
  await app.click('[aria-label="关闭外观"]');
  await app.until(() => !document.querySelector('.app-sidebar').inert);
  assert(await app.run(() => {
    const pill = document.querySelector('#workbench-nav .glass-indicator');
    const selected = document.querySelector('#workbench-nav [aria-current="page"]');
    return !!pill && Math.abs(pill.getBoundingClientRect().y - selected.getBoundingClientRect().y) < 0.7;
  }), 'lost the selected navigation indicator after changing motion preferences in a dialog');
  return { viewport, mousePresses, cycles, reverse, autoBreakpoint: true, reducedMotionAndSpace: true, restoredIndicator: true };
}

async function verifyDisclosures(app) {
  const nav = label => app.click(`.nav-button[aria-label="${label}"]`);
  const option = '.picker-popup [role="option"]';
  const transitions = {};
  const check = async (name, selector, action, show, hide) => {
    const open = await samples(app, selector, action, show);
    const height = open.at(-1).size;
    assert(height > 15, name);
    return { height, opening: expectMotion(open, 0, height), hide };
  };

  await nav('随手记');
  const notes = '.notes-filters .inline-disclosure';
  const noteFilter = '[aria-label="笔记分类"]';
  await app.click(noteFilter);
  await app.until(() => !!document.querySelector('.picker-popup [aria-label="搜索笔记分类"]'));
  const closeNotes = await samples(app, notes, '.notes-filters button', '归档');
  const openNotes = await samples(app, notes, '.notes-filters button', '笔记');
  transitions.notes = [expectMotion(closeNotes, closeNotes[0].size, 0), expectMotion(openNotes, 0, closeNotes[0].size)];
  assert(await app.run(() => !document.querySelector('.picker-popup') && !document.querySelector('.notes-filters .inline-disclosure').inert));

  await nav('任务与项目');
  await app.until(() => !!document.querySelector('.tasks-page input[placeholder^="搜索任务"]'));
  await app.run(() => {
    const search = document.querySelector('.tasks-page input[placeholder^="搜索任务"]');
    search.focus({ preventScroll: true });
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, '定位按钮测试');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const clearSearch = '[aria-label="清除任务搜索"]';
  await app.until(selector => !!document.querySelector(selector) && document.querySelector('.page-transition')?.getAnimations().length === 0, clearSearch);
  transitions.clearTaskSearchPress = await pressInPlace(app, clearSearch);
  await app.until(selector => !document.querySelector(selector), clearSearch);
  await app.click('.tasks-page button', '新建任务');
  const task = '.form-dialog[role="dialog"] .inline-disclosure';
  const kind = '[role="dialog"] [aria-label="任务分类"]';
  await app.click(kind);
  const taskMotion = await check('task category', task, option, '自定义...', '工作');
  await app.click(kind);
  transitions.task = [taskMotion.opening, expectMotion(await samples(app, task, option, taskMotion.hide), taskMotion.height, 0)];
  assert(await app.run(() => document.querySelector('[role="dialog"] [aria-label="分类名称"]').disabled));
  await app.click('[aria-label="关闭任务编辑器"]');

  await nav('家人与纪念日');
  await app.click('main button', '新增家人或纪念日');
  transitions.calendar = await app.run(async () => {
    [...document.querySelectorAll('[role="dialog"] button')].find(el => el.textContent.includes('公历 (阳历)')).click();
    const until = performance.now() + 250;
    while (performance.now() < until) {
      await new Promise(requestAnimationFrame);
      if (document.querySelector('[role="dialog"] .state-enter')?.getAnimations().some(a => a.transitionProperty === 'opacity')) return true;
    }
    return false;
  });
  assert(transitions.calendar, 'calendar mode did not transition');
  await app.click('[aria-label="关闭家人和纪念日编辑器"]');

  await nav('记账本');
  await app.click('.ledger-toolbar button', '资金账户');
  await app.click('.ledger-toolbar button', '新建账户');
  const credit = '.ledger-dialog[role="dialog"] .inline-disclosure';
  const accountKind = '[role="dialog"] [aria-label="账户类型"]';
  await app.click(accountKind);
  const creditMotion = await check('credit limit', credit, option, '信用账户', '现金');
  await app.run(() => { document.querySelector('[name="limit"]').value = '42.50'; });
  await app.click(accountKind);
  transitions.credit = [creditMotion.opening, expectMotion(await samples(app, credit, option, creditMotion.hide), creditMotion.height, 0)];
  assert(await app.run(() => !new FormData(document.querySelector('.ledger-dialog[role="dialog"] form')).has('limit')));
  await app.click(accountKind);
  await app.click(option, '信用账户');
  assert.equal(await app.run(() => new FormData(document.querySelector('.ledger-dialog[role="dialog"] form')).get('limit')), '42.50');
  await app.click('.ledger-dialog[role="dialog"] [aria-label="关闭"]');
  return transitions;
}

(async () => {
  const host = process.argv[2] ?? 'webview2';
  const destination = fs.realpathSync(process.argv[3] ?? 'release');
  const data = fs.mkdtempSync(path.join(destination, `motion-${host}-`));
  const options = { electron: host === 'electron' };
  const app = await desktop(data, options);
  const report = { host };
  try {
    await app.client.send('Page.bringToFront');
    report.sidebar = await verifySidebar(app);
    report.disclosures = await verifyDisclosures(app);
  } finally { await app.close(); }
  const reopened = await desktop(data, options);
  try {
    report.reopenedCompact = await reopened.run(() => document.querySelector('.app-sidebar').offsetWidth === 69);
    assert(report.reopenedCompact, 'reopened with a different sidebar mode');
  } finally { await reopened.close(); }
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
