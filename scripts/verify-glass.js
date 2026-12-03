const assert = require('node:assert/strict');
const { sleep } = require('./desktop-driver');
async function contrast(app, scenario = '') {
  const probes = await app.run(() => {
    const candidates = [
      '.app-brand h1',
      '.nav-button[aria-current] span',
      '.nav-button:not([aria-current]) span',
      '.profile-name strong',
      '.header-date span',
      '.hero-content h2',
      '.dashboard-task-title, .task-rows .row-empty',
      '.dashboard-ledger small',
      '.dashboard-aside h3',
    ];
    return candidates.map((selector) => {
      const el = document.querySelector(selector),
        box = el.getBoundingClientRect(),
        c = getComputedStyle(el).color;
      el.dataset.measureInk = 'true';
      return {
        selector,
        c,
        x: box.left + box.width * 0.35,
        y: box.top + box.height * 0.45,
        width: innerWidth,
        height: innerHeight,
      };
    });
  });
  await app.run(() => {
    const style = document.createElement('style');
    style.id = 'qa-contrast-style';
    style.textContent = '[data-measure-ink]{color:transparent!important;text-shadow:none!important}';
    document.head.append(style);
  });
  const { data } = await app.client.send('Page.captureScreenshot', { format: 'png' });
  const ratios = await app.run(
    async (data, probes) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const c = document.createElement('canvas');
      c.width = image.width;
      c.height = image.height;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      const lum = (r, g, b) =>
        [r, g, b]
          .map((v) => v / 255)
          .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
          .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
      return probes.map((p) => {
        const fg = lum(...p.c.match(/[\d.]+/g).map(Number)),
          rgb = ctx.getImageData(
            Math.round((p.x * c.width) / p.width),
            Math.round((p.y * c.height) / p.height),
            1,
            1
          ).data,
          bg = lum(...rgb);
        return {
          selector: p.selector,
          ratio: Math.round(((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)) * 100) / 100,
        };
      });
    },
    data,
    probes
  );
  await app.run(() => {
    document.querySelector('#qa-contrast-style').remove();
    document.querySelectorAll('[data-measure-ink]').forEach((e) => delete e.dataset.measureInk);
  });
  for (const p of ratios)
    assert(p.ratio >= (p.selector === '.hero-content h2' ? 3 : 4.5), scenario + ' ' + p.selector + ' 文字对比度 ' + p.ratio);
  return ratios;
}
async function motion(app) {
  const source = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../src/appearance/spring.ts'),
    'utf8'
  );
  const js = require('typescript').transpile(source, { module: require('typescript').ModuleKind.CommonJS });
  const { advance } = require('node:vm').runInNewContext(js + '; exports', { exports: {} });
  const results = [60, 90, 120, 144, 165, 240].map((hz) => {
    const state = { x: 1, v: 0, target: 0.969, at: 0 };
    for (let i = 1; i / hz < 0.1; i++) advance(state, (1000 * i) / hz);
    advance(state, 100);
    state.target = 1;
    for (let i = 1; i / hz < 0.125; i++) advance(state, 100 + (1000 * i) / hz);
    advance(state, 225);
    return state;
  });
  for (const s of results)
    assert(Math.abs(s.x - results[0].x) < 1e-10 && Math.abs(s.v - results[0].v) < 1e-10);

  await app.nav('今日总览');
  const button = '.nav-button';
  for (const key of ['Enter', ' ']) {
    await app.run(
      (s, k) =>
        document.querySelector(s).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })),
      button,
      key
    );
    await app.wait(
      (s) =>
        Number(document.querySelector(s).style.getPropertyValue('--press-depth')) > 0.5 &&
        Number(document.querySelector(s).style.getPropertyValue('--press-depth')) < 0.996,
      button
    );
    await app.run(
      (s, k) =>
        document.querySelector(s).dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true })),
      button,
      key
    );
    await app.wait((s) => !document.querySelector(s).style.getPropertyValue('--press-depth'), button);
  }
  await app.run((s) => {
    const el = document.querySelector(s);
    for (let i = 0; i < 12; i++)
      for (const t of ['pointerdown', 'pointercancel'])
        el.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0 }));
  }, button);
  await sleep(240);
  assert(await app.run((s) => !document.querySelector(s).style.getPropertyValue('--press-depth'), button));
  await app.client.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await app.wait(() => document.documentElement.dataset.reduced === 'true');
  await app.run(
    (s) =>
      document.querySelector(s).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })),
    button
  );
  await sleep(35);
  assert(await app.run((s) => !document.querySelector(s).style.getPropertyValue('--press-depth'), button));
  await app.client.send('Emulation.setEmulatedMedia', { features: [] });
  await app.wait(() => document.documentElement.dataset.reduced === 'false');
}
async function transitionTiming(app) {
  return app.run(async () => {
    const nav = text => [...document.querySelectorAll('.nav-button')].find(b=>b.textContent.startsWith(text)).click();
    const actions = [
      [160,()=>nav('任务与项目')],[440,()=>document.querySelector('.tasks-page [data-tabs] button:nth-of-type(2)').click()],
      [660,()=>nav('记账本')],[900,()=>document.querySelector('[aria-label="快捷外观"]').click()],
      [1190,()=>document.querySelector('[aria-label="关闭外观"]').click()],[1460,()=>nav('今日总览')]
    ];
    const gaps=[];let previous, step=0;const start=performance.now();
    await new Promise((done,reject)=>{
      const tick=t=>{
        try{
          if(previous!==undefined)gaps.push(t-previous);previous=t;
          if(step<actions.length && t-start>=actions[step][0]) actions[step++][1]();
          if(t-start<1800)requestAnimationFrame(tick);else done();
        }catch(e){reject(e);}
      };
      requestAnimationFrame(tick);
    });
    gaps.sort((a,b)=>a-b);
    return {frames:gaps.length,actions:step,medianMs:gaps[Math.floor(gaps.length*.5)],p95Ms:gaps[Math.floor(gaps.length*.95)],maxMs:gaps.at(-1)};
  });
}
async function presets(app) {
  await app.click('[aria-label="快捷外观"]');
  const control=(label,value)=>app.wait((label,value)=>{
    const scope=document.querySelector('.appearance-popover');
    const row=[...scope.querySelectorAll('label')].find(el=>el.textContent.trim().startsWith(label));
    const el=row?.querySelector('input,select');
    if(!el)return false;
    if(el.type==='checkbox'){if(el.checked!==value)el.click();}
    else {Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,value);
      el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));}
    return true;
  },label,value);
  for (const key of ['aurora','dusk','paper','night','lake']) {
    await app.click('.wall-choice:has([data-wall="'+key+'"])');
    await app.wait(k=>document.querySelector('.wallpaper-stage').dataset.preset===k,key);
  }
  await app.click('.wall-choice:has([data-wall="dusk"])');await control('跟随壁纸取色',true);
  await app.wait(()=>document.documentElement.style.getPropertyValue('--accent-h')==='265');
  await control('壁纸模糊','11');await control('玻璃磨砂','27');await control('玻璃底色浓度','47');
  await app.wait(()=>document.documentElement.style.getPropertyValue('--glass-blur')==='27px'&&
    document.querySelector('.wallpaper-stage').style.getPropertyValue('--wall-blur')==='11px');
  await control('随背景调节可读性',false);await control('壁纸可见度','11');
  const before=await app.run(()=>document.documentElement.style.getPropertyValue('--glass-alpha'));
  await control('壁纸可见度','95');assert.equal(await app.run(()=>document.documentElement.style.getPropertyValue('--glass-alpha')),before);
  await control('随背景调节可读性',true);
  await app.wait(old=>document.documentElement.style.getPropertyValue('--glass-alpha')!==old,before);
  await app.click('.appearance-popover button','还原默认壁纸与玻璃');
  await app.wait(async()=>{const s=await electronAPI.settings.get();return s.wallpaper==='lake'&&s.glass_blur===18&&s.glass_opacity===68&&
    s.smart_glass&&!s.wallpaper_accent&&s.wallpaper_visibility===82&&s.wallpaper_blur===0;});
  await app.click('[aria-label="关闭外观"]');
}
module.exports = { contrast, motion, transitionTiming, presets };
