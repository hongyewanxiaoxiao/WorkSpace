const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { desktop } = require('./upgrade-driver'),
  { sleep } = require('./desktop-driver');
const host = process.argv[2] || 'webview2',
  ffmpeg = process.argv[3] || 'ffmpeg',
  mode = process.argv[4] || 'all';
const destination = path.resolve(process.argv[5] || 'release/verification-' + require('../package.json').version),
  release = fs.realpathSync(path.resolve('release'));
const temp = fs.mkdtempSync(path.join(release, '.qa-optics-'));
fs.mkdirSync(destination, { recursive: true });
const key = (client, type, key, code, k) =>
  client.send('Input.dispatchKeyEvent', {
    type,
    key,
    code,
    windowsVirtualKeyCode: k,
    nativeVirtualKeyCode: k, ...(key==='Enter' && type==='keyDown' ? {text:'\r',unmodifiedText:'\r'} : {}),
  });
async function tap(app, selector) {
  const point = await app.run((s) => {
    const e = document.querySelector(s);
    if (!e) throw Error(s);
    const r = e.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, selector);
  for (const [type, buttons] of [
    ['mousePressed', 1],
    ['mouseReleased', 0],
  ])
    await app.client.send('Input.dispatchMouseEvent', {
      type,
      ...point,
      button: 'left',
      buttons,
      clickCount: 1,
    });
}
async function measure(app, kind) {
  const displayed = [],
    marks = {};
  const stop = app.client.on('Tracing.dataCollected', ({ value }) => {
    for (const e of value) {
      if (e.name === 'Display::FrameDisplayed') displayed.push(e.ts);
      else if (e.name === 'wb-measure-start' || e.name === 'wb-measure-end') marks[e.name] = e.ts;
    }
  });
  const done = new Promise((resolve) => {
    const off = app.client.on('Tracing.tracingComplete', () => {
      off();
      resolve();
    });
  });
  await app.client.send('Tracing.start', {
    categories: 'viz,blink.user_timing',
    transferMode: 'ReportEvents',
  });
  let frame;
  try {
    frame = await app.run(async (kind) => {
      const area = document.querySelector('main');
      const btn = (t) =>
        [...document.querySelectorAll('.appearance-popover button')].find((e) => e.textContent.trim() === t);
      const act = (b) => {
        if (b) {
          const r = b.getBoundingClientRect();
          b.dispatchEvent(
            new MouseEvent('click', {
              bubbles: true,
              detail: 1,
              clientX: r.x + r.width / 2,
              clientY: r.y + r.height / 2,
            })
          );
        }
      };
      const gaps = [], slowFrames = [];
      let phase = kind;
      let direction = 1,
        last = 0,
        step = 0;
      const start = performance.now();
      performance.mark('wb-measure-start');
      await new Promise((resolve) => {
        function tick(time) {
          if (last) {
            const gap = time - last;
            gaps.push(gap);
            if (gap > 30) slowFrames.push({phase, atMs:Math.round(last-start), gapMs:+gap.toFixed(2)});
          }
          last = time;
          if (kind === 'scroll') {
            if (area.scrollTop >= area.scrollHeight - area.clientHeight - 4) direction = -1;
            if (area.scrollTop < 4) direction = 1;
            area.scrollTop += direction * 3;
          } else {
            const events = [
              () => act(document.querySelector('[aria-label="快捷外观"]')),
              () => act(btn('深色')),
              () => act(btn('浅色')),
              () => act(document.querySelector('[aria-label="关闭外观"]')),
            ];
            if (step < events.length && time - start >= [40, 240, 630, 1030][step]) {
              phase = ['open', 'dark', 'light', 'close'][step];
              events[step++]();
            }
          }
          if (time - start < (kind === 'scroll' ? 2300 : 1310)) requestAnimationFrame(tick);
          else resolve();
        }
        requestAnimationFrame(tick);
      });
      performance.mark('wb-measure-end');
      gaps.sort((a, b) => a - b);
      return {
        samples: gaps.length,
        median: gaps[Math.floor(gaps.length * 0.5)],
        p95: gaps[Math.floor(gaps.length * 0.95)],
        max: gaps.at(-1),
        actions: step, slowFrames,
      };
    }, kind);
  } finally {
    await app.client.send('Tracing.end');
    await done;
    stop();
  }
  const points = [
    ...new Set(displayed.filter((n) => n >= marks['wb-measure-start'] && n <= marks['wb-measure-end'])),
  ].sort((a, b) => a - b);
  const gaps = points
    .slice(1)
    .map((v, i) => (v - points[i]) / 1000)
    .sort((a, b) => a - b);
  return {
    raf: frame,
    displayed: points.length,
    displayMedian: gaps[Math.floor(gaps.length * 0.5)],
    displayP95: gaps[Math.floor(gaps.length * 0.95)],
    displayMax: gaps.at(-1),
  };
}
async function themeInputs(app) {
  const swatch = n => '.appearance-popover fieldset:first-child button:nth-of-type('+n+')';
  await app.click('[aria-label="快捷外观"]');
  await tap(app,swatch(2));
  await app.until(()=>document.documentElement.dataset.themeMotion==='radial' &&
    document.getAnimations().some(a=>a.animationName==='theme-reveal'));
  await tap(app,swatch(1));
  await app.until(async()=>document.documentElement.dataset.theme==='light' && !document.documentElement.dataset.themeMotion && (await electronAPI.settings.get()).theme==='light');
  await app.run(s=>document.querySelector(s).focus(),swatch(2));
  await key(app.client,'keyDown','Enter','Enter',13);await key(app.client,'keyUp','Enter','Enter',13);
  await app.until(()=>document.documentElement.dataset.themeMotion==='fade');
  await app.until(()=>document.documentElement.dataset.theme==='dark' && !document.documentElement.dataset.themeMotion);
  await app.client.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await app.until(()=>document.documentElement.dataset.reduced==='true');
  await tap(app,swatch(1));
  await app.until(()=>document.documentElement.dataset.theme==='light' && !document.documentElement.dataset.themeMotion);
  await app.client.send('Emulation.setEmulatedMedia',{features:[]});await app.click('[aria-label="关闭外观"]');
  return {pointer:'radial', rapid:'last-selection', keyboard:'fade', reduced:'immediate'};
}
async function record(app) {
  const frames = [];
  const off = app.client.on('Page.screencastFrame', (e) => {
    frames.push({ image: Buffer.from(e.data, 'base64'), ts: e.metadata.timestamp });
    void app.client.send('Page.screencastFrameAck', { sessionId: e.sessionId });
  });
  await app.client.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 93,
    maxWidth: 1600,
    maxHeight: 1000,
    everyNthFrame: 1,
  });
  await sleep(240);
  await tap(app, '[aria-label="快捷外观"]');
  await sleep(470);
  await tap(app, '.appearance-popover fieldset:first-child button:nth-of-type(2)');
  await sleep(780);
  await tap(app, '.appearance-popover fieldset:first-child button:nth-of-type(1)');
  await sleep(680);
  await tap(app, '[aria-label="关闭外观"]');
  await sleep(260);
  await tap(app, '.nav-button[aria-label="设置与备份"]');
  await sleep(380);
  await tap(app, '.picker-trigger[aria-label="启动默认页面"]');
  await sleep(600);
  await key(app.client, 'keyDown', 'Escape', 'Escape', 27);
  await key(app.client, 'keyUp', 'Escape', 'Escape', 27);
  await sleep(250);
  await app.client.send('Page.stopScreencast');
  off();
  assert(frames.length > 18, 'recorded native frames');
  const lines = [];
  frames.forEach((f, i) => {
    const n = 'frame-' + i + '.jpg';
    fs.writeFileSync(path.join(temp, n), f.image);
    lines.push(
      "file '" + n + "'",
      'duration ' + (i + 1 < frames.length ? Math.max(0.0001, frames[i + 1].ts - f.ts) : 0.35)
    );
  });
  lines.push("file 'frame-" + (frames.length - 1) + ".jpg'");
  fs.writeFileSync(path.join(temp, 'frames.txt'), lines.join('\n'));
  execFileSync(
    ffmpeg,
    [
      '-loglevel',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      path.join(temp, 'frames.txt'),
      '-vf',
      'fps=60,scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v',
      'libx264',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-y',
      path.join(destination, '液态玻璃与主题切换.mp4'),
    ],
    { windowsHide: true }
  );
  return { frames: frames.length, seconds: frames.at(-1).ts - frames[0].ts };
}
async function opticalGrid(app, report) {
  const grid = await app.run(() => {
    const c = document.createElement('canvas');
    c.width = 1350;
    c.height = 840;
    const p = c.getContext('2d');
    p.fillStyle = '#d7ecf0';
    p.fillRect(0, 0, c.width, c.height);
    for (let x = 0; x < c.width; x += 11) {
      p.fillStyle = x % 22 ? '#155675' : '#27718b';
      p.fillRect(x, 0, 3, c.height);
    }
    for (let y = 0; y < c.height; y += 15) {
      p.fillStyle = '#67a8a4';
      p.fillRect(0, y, c.width, 3);
    }
    return c.toDataURL('image/png').split(',')[1];
  });
  const file = path.join(temp, 'grid.png');
  fs.writeFileSync(file, Buffer.from(grid, 'base64'));
  if (host === 'webview2') {
    await app.click('[aria-label="快捷外观"]');
    await app.click('.appearance-popover button', '导入图片或视频');
    await app.win('file', file);
    await app.click('.wallpaper-crop-dialog[role="dialog"] button', '应用裁切');
    await app.until(() => document.querySelector('.wallpaper-stage').dataset.preset === 'local');
    await app.click('[aria-label="关闭外观"]');
  } else {
    // Exercise the packaged Chromium compositor on the same diagnostic image without native file-dialog automation.
    await app.run(async (grid) => {
      const img = document.querySelector('.wallpaper-art img');
      img.removeAttribute('srcset');
      img.src = 'data:image/png;base64,' + grid;
      await img.decode();
    }, grid);
  }
  await app.until(() => document.documentElement.dataset.wallOptics === 'on');
  await sleep(400);
  const on = path.join(destination, host + '-网格折射.png'),
    off = path.join(temp, 'plain.png');
  await app.shot(on);
  await app.run(() => (document.querySelector('.wallpaper-optics').style.visibility = 'hidden'));
  await sleep(90);
  await app.shot(off);
  await app.run(() => (document.querySelector('.wallpaper-optics').style.visibility = ''));
  const region = await app.run(() => {
    const b = document.querySelector('.dashboard-hero').getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height, viewport: innerWidth };
  });
  const program = [
    'from PIL import Image,ImageChops,ImageStat',
    'import sys,json',
    'a,b=[Image.open(s).convert("RGB") for s in sys.argv[1:3]]',
    'r=json.loads(sys.argv[3]);k=a.width/r["viewport"]',
    'def sample(left,top,right,bottom):',
    ' box=tuple(round(v*k) for v in (left,top,right,bottom)); d=ImageChops.difference(a.crop(box),b.crop(box));return round(sum(ImageStat.Stat(d).mean)/3,3)',
    'x,y,w,h=[r[n] for n in ("x","y","width","height")]',
    'print(json.dumps({"rim":sample(x+w*.62,y+2,x+w*.86,y+11),"center":sample(x+w*.62,y+32,x+w*.86,y+48)}))',
  ].join('\n');
  report.grid = JSON.parse(
    execFileSync('python', ['-c', program, on, off, JSON.stringify(region)], {
      encoding: 'utf8',
      windowsHide: true,
    })
  );
  assert(
    report.grid.rim > 2 && report.grid.center < report.grid.rim * 0.2,
    'rim distortion vs flat interior ' + JSON.stringify(report.grid)
  );
}
async function checkFloatingGlass(app) {
  await app.click('[aria-label="快捷外观"]');
  await sleep(350);
  const rect=await app.run(()=>{
    const p=document.createElement('div');p.id='qa-paper-under-glass';
    Object.assign(p.style,{position:'fixed',inset:'0',zIndex:'25',pointerEvents:'none',
      background:'repeating-linear-gradient(17deg,#196183 0 3px,#f2dec4 3px 10px)'});
    document.querySelector('.app-shell').append(p);
    const r=document.querySelector('.appearance-popover').getBoundingClientRect();
    return {x:r.x,y:r.y,w:r.width,viewport:innerWidth};
  });
  await sleep(120);
  const on=path.join(temp,'floating-on.png'), off=path.join(temp,'floating-off.png');
  await app.shot(on);
  await app.run(()=>document.querySelectorAll('.appearance-popover .floating-rim i').forEach(el=>el.style.backdropFilter='none'));
  await sleep(120);await app.shot(off);
  const code=['from PIL import Image,ImageStat,ImageChops','import json,sys',
    'a,b=[Image.open(p).convert("RGB") for p in sys.argv[1:3]]','r=json.loads(sys.argv[3]); k=a.width/r["viewport"]',
    'def score(y1,y2):',' box=tuple(round(i*k) for i in (r["x"]+r["w"]*.22,r["y"]+y1,r["x"]+r["w"]*.8,r["y"]+y2)); return round(sum(ImageStat.Stat(ImageChops.difference(a.crop(box),b.crop(box))).mean)/3,3)',
    'print(json.dumps({"rim":score(2,5),"center":score(25,35)}))'].join('\n');
  const energy=JSON.parse(execFileSync('python',['-c',code,on,off,JSON.stringify(rect)],{encoding:'utf8',windowsHide:true}));
  assert(energy.rim>2 && energy.center<1,'popup must refract underlying content '+JSON.stringify(energy));
  await app.run(()=>document.querySelector('#qa-paper-under-glass').remove());
  await app.click('[aria-label="关闭外观"]');
  return energy;
}

async function checkControls(app) {
  const pressKey = async (name, number) => {
    await key(app.client, 'keyDown', name, name, number);
    await key(app.client, 'keyUp', name, name, number);
  };
  const notePicker = '.picker-trigger[aria-label="笔记分类"]';
  const sample = (kind, selector, ms = 360) => app.run((kind, selector, ms) => {
    const el = document.querySelector(selector), values = [];
    const header = document.querySelector('.app-header'), editor = document.querySelector('.note-editor');
    const start = performance.now();
    return new Promise(resolve => {
      function frame() {
        if (kind === 'layout') {
          values.push([header.clientWidth, editor.clientWidth, editor.getBoundingClientRect().x]);
        } else if (kind === 'check') {
          values.push(parseFloat(getComputedStyle(el).strokeDashoffset));
        } else {
          const knob = kind === 'switch' ? getComputedStyle(el, '::after') : getComputedStyle(el);
          const [x = 1, y = x] = knob.scale === 'none' ? [] : knob.scale.split(' ').map(Number);
          const matrix = new DOMMatrix(knob.transform);
          values.push([parseFloat(knob.translate) || 0, x * matrix.a, y * matrix.d]);
        }
        if (performance.now() - start < ms) requestAnimationFrame(frame);
        else resolve(values);
      }
      frame();
    });
  }, kind, selector, ms);

  await app.click('.nav-button[aria-label="随手记"]');
  await app.until(() => !!document.querySelector('.notes-filters'));
  await sleep(300);
  const layout = sample('layout', notePicker, 680);
  await tap(app, notePicker);
  await app.until(() => document.activeElement?.matches('.picker-search input'));
  const open = await app.until(() => {
    const chevron = document.querySelector('.picker-trigger svg'), panel = document.querySelector('.picker-popup');
    return panel && new DOMMatrix(getComputedStyle(chevron).transform).a < -.99 && {
      surface: getComputedStyle(panel).backgroundColor, filter: getComputedStyle(panel).backdropFilter,
      rimCount: panel.querySelectorAll('.floating-rim').length,
    };
  });
  assert.match(open.surface, /^rgb\(/);
  assert.equal(open.filter, 'none');
  assert.equal(open.rimCount, 0);
  await pressKey('Escape', 27);
  await app.until(() => {
    const btn = document.querySelector('.picker-trigger');
    return document.activeElement === btn && btn.getAttribute('aria-expanded') === 'false' &&
      new DOMMatrix(getComputedStyle(btn.querySelector('svg')).transform).a > .99;
  });
  const frames = await layout;
  assert(frames.length > 3);
  for (const box of frames) assert.deepEqual(box, frames[0], 'opening a picker resized the page');

  await app.click('.nav-button[aria-label="设置与备份"]');
  const simple = '.picker-trigger[aria-label="启动默认页面"]';
  await tap(app, simple);
  await app.until(() => document.querySelector('.picker-trigger[aria-expanded=true]') &&
    new DOMMatrix(getComputedStyle(document.querySelector('.picker-chevron')).transform).a < -.99);
  await pressKey('Escape', 27);
  await app.until(s => document.activeElement?.matches(s), simple);

  const box = '.reminder-presets label:first-child input', mark = '.reminder-presets label:first-child path';
  const initial = await app.run(s => document.querySelector(s).checked, box);
  for (const target of [!initial, initial]) {
    const recording = sample('check', mark);
    await tap(app, box);
    const values = await recording;
    assert(values.some(x => x > .05 && x < .95), 'missing intermediate check stroke');
    assert(Math.abs(values.at(-1) - (target ? 0 : 1.02)) < .002, 'wrong check stroke endpoint');
    await app.until(async (s, expected) => !document.querySelector(s).disabled &&
      (await electronAPI.settings.get()).notify_lead_days.includes(14) === expected, box, target);
  }
  const reversedAt = await app.run(async (s, p) => {
    const input = document.querySelector(s), path = document.querySelector(p);
    const offset = () => parseFloat(getComputedStyle(path).strokeDashoffset);
    input.click();
    const start = performance.now();
    while (performance.now() - start < 600) {
      await new Promise(requestAnimationFrame);
      const drawn = offset();
      if (!input.disabled && drawn > .15 && drawn < .85) {
        input.click();
        return {before: drawn, after: offset()};
      }
    }
  }, box, mark);
  assert(reversedAt && Math.abs(reversedAt.before - reversedAt.after) < .12, 'interrupted check stroke jumped');
  await app.until((s, p, initial) => document.querySelector(s).checked === initial &&
    Math.abs(parseFloat(getComputedStyle(document.querySelector(p)).strokeDashoffset) - (initial ? 0 : 1.02)) < .002,
    box, mark, initial);

  await app.click('[aria-label="快捷外观"]');
  await app.run(async () => {
    await new Promise(requestAnimationFrame);
    await Promise.all(document.querySelector('.appearance-popover').getAnimations().map(a => a.finished));
  });
  const toggle = '.appearance-controls input[role=switch]';
  const on = await app.run(s => document.querySelector(s).checked, toggle);
  const switchCenter = await app.run(s => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, toggle);
  await app.client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...switchCenter, button: 'left', buttons: 1, clickCount: 1 });
  await app.until(s => parseFloat(getComputedStyle(document.querySelector(s), '::after').scale) < .94, toggle);
  const travel = sample('switch', toggle);
  await app.client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...switchCenter, button: 'left', buttons: 0, clickCount: 1 });
  const knobFrames = await travel, target = on ? 0 : 14;
  const positions = knobFrames.map(([x]) => x);
  const rebound = Math.max(...knobFrames.map(([, scale]) => scale));
  const overshoot = on ? -Math.min(...positions) : Math.max(...positions) - 14;
  assert(overshoot > .05 && overshoot < 1, 'switch overshoot ' + overshoot);
  assert(knobFrames.every(([, x, y]) => Math.abs(x - y) < .001), 'switch changed shape while moving');
  assert(rebound > 1.002 && rebound < 1.04 && knobFrames.at(-1)[1] === 1, 'switch scale rebound ' + rebound);
  assert(Math.abs(positions.at(-1) - target) < .01);

  const range = '.slider-control input[aria-label="玻璃底色浓度"]';
  const thumbSelector = '.slider-control:has(input[aria-label="玻璃底色浓度"]) .slider-thumb';
  const rail = await app.run(s => {
    const input = document.querySelector(s), panel = input.closest('.appearance-scroll');
    const r = input.nextElementSibling.getBoundingClientRect();
    return { x: r.left, y: r.top + r.height / 2, width: r.width, overflow: panel.scrollWidth - panel.clientWidth };
  }, range);
  assert.equal(rail.overflow, 0, 'hidden slider geometry caused horizontal overflow');
  const move = (type, fraction, buttons) => app.client.send('Input.dispatchMouseEvent', {
    type, x: rail.x + rail.width * fraction, y: rail.y,
    button: 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1,
  });
  await move('mousePressed', .2, 1);
  await app.until(s => parseFloat(getComputedStyle(document.querySelector(s)).scale) < .93, thumbSelector);
  const thumbDesign = await app.run(s => {
    const thumb = document.querySelector(s), bounds = thumb.getBoundingClientRect();
    const shell = getComputedStyle(thumb), center = getComputedStyle(thumb, '::before');
    return { width: bounds.width, height: bounds.height, diameter: parseFloat(shell.width),
      centerDiameter: parseFloat(center.width), clearance: parseFloat(center.left), shell: shell.backgroundColor,
      center: center.backgroundColor, centerShadow: center.boxShadow, outline: shell.outlineStyle };
  }, thumbSelector);
  assert(Math.abs(thumbDesign.width - thumbDesign.height) < .05, 'slider flattened while pressed');
  assert.deepEqual([thumbDesign.diameter, thumbDesign.centerDiameter, thumbDesign.clearance], [18, 12, 3]);
  assert.equal(thumbDesign.shell, 'rgb(255, 255, 255)');
  assert.notEqual(thumbDesign.center, thumbDesign.shell);
  assert.equal(thumbDesign.centerShadow, 'none');
  assert.equal(thumbDesign.outline, 'none');
  for (const fraction of [.4, .75, 0]) {
    await move('mouseMoved', fraction, 1);
    await app.until((s, fraction) => {
      const input = document.querySelector(s), rail = input.nextElementSibling.getBoundingClientRect();
      const thumb = input.parentElement.querySelector('.slider-thumb').getBoundingClientRect();
      return Math.abs(input.valueAsNumber / 100 - fraction) <= .01 &&
        Math.abs(thumb.left + thumb.width / 2 - rail.left - rail.width * input.valueAsNumber / 100) < 1 &&
        parseInt(input.closest('label').querySelector('output').value) === input.valueAsNumber;
    }, range, fraction);
  }
  const sliderFrames = sample('slider', thumbSelector);
  await move('mouseReleased', 0, 0);
  const released = await sliderFrames, sliderScale = released.at(-1)[1];
  assert(released.every(([, x, y]) => Math.abs(x - y) < .001), 'slider changed shape during release');
  const sliderRebound = Math.max(...released.map(([, scale]) => scale));
  assert(sliderRebound > sliderScale + .002 && sliderRebound < 1.08, 'slider scale rebound ' + sliderRebound);
  await pressKey('ArrowRight', 39);
  await app.until(async s => document.querySelector(s).valueAsNumber === 1 &&
    (await electronAPI.settings.get()).glass_opacity === 1, range);
  await pressKey('Home', 36);
  await app.until(async () => (await electronAPI.settings.get()).glass_opacity === 0);
  await app.click('[aria-label="关闭外观"]');
  const sidebar = await app.run(() => ['.app-sidebar', '.app-sidebar .glass-indicator', '.settings-card'].map(s => {
    const style = getComputedStyle(document.querySelector(s));
    return [parseFloat(style.borderTopWidth), style.boxShadow];
  }));
  assert.deepEqual(sidebar.slice(0, 2), [[0, 'none'], [0, 'none']]);
  assert(sidebar[2][0] > 0, 'right panel border');
  await app.client.send('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await app.until(() => document.documentElement.dataset.reduced === 'true');
  await tap(app, box);
  await app.until((s, expected) => document.querySelector(s).checked === expected, box, !initial);
  assert(await app.run(s => document.querySelector(s).getAnimations().length === 0, mark));
  await app.client.send('Emulation.setEmulatedMedia', {features:[{name:'forced-colors',value:'active'}]});
  await app.until(s => getComputedStyle(document.querySelector(s)).appearance === 'auto', box);
  assert.equal(await app.run(s => getComputedStyle(document.querySelector(s).nextElementSibling).display, box), 'none');
  return {layoutFrames:frames.length, headerWidth:frames[0][0], popup:open, checkbox:'draw/erase', reversedAt,
    switchOvershootPx:+overshoot.toFixed(3), switchRebound:+rebound.toFixed(4),
    slider:'drag/click/keyboard', sliderRebound:+sliderRebound.toFixed(4), thumbDesign,
    sidebar, reducedMotion:true, forcedColors:true};
}
(async () => {
  const app = await desktop(path.join(temp, 'profile'), { electron: host === 'electron' });
  const report = {};
  try {
    await app.client.send('Page.bringToFront');
    if (mode === 'controls') {
      const result = await checkControls(app);
      fs.writeFileSync(path.join(destination, host + '-控件交互.json'), JSON.stringify(result, null, 2));
      console.log(host, result);
      return;
    }
    await app.until(() => document.documentElement.dataset.wallOptics === 'on');
    await app.click('[aria-label="快捷外观"]');
    await app.click('.appearance-popover button', '浅色');
    await app.click('[aria-label="关闭外观"]');
    await app.until(
      () =>
        document.documentElement.dataset.theme === 'light' && !document.documentElement.dataset.themeMotion
    );
    await sleep(300);
    report.native = await app.display();
    if (mode === 'perf') report.graphics = await app.graphics();
    assert(
      (host==='webview2' ? report.native.perMonitorV2 : ['per-monitor','per-monitor-v2'].includes(report.native.awareness)) &&
        Math.abs(report.native.dpr - report.native.monitorPercent / 100) < 0.01,
      'native DPI ' + JSON.stringify(report.native)
    );
    assert(Math.abs(report.native.capture[0] - report.native.width) <= 2, 'physical pixel width');
    if(mode==='layout'){
      const views=['今日总览','任务与项目','随手记','记账本','家人与纪念日','AI 控制台','个人资料','设置与备份'];
      report.pages=[];
      for(const ratio of [1,1.25,1.5,2]){
        const width=Math.round(1868/ratio),height=Math.round(1204/ratio);
        await app.client.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:ratio,mobile:false});
        for(const label of views){
          await app.click('.nav-button[aria-label="'+label+'"]');
          await app.until(n=>document.querySelector('.nav-button[aria-current=page]')?.getAttribute('aria-label')===n,label);
          const result=await app.run(()=>{const box=document.querySelector('main');return {overflow:box.scrollWidth-box.clientWidth,dpr:devicePixelRatio,width:innerWidth}});
          assert(result.overflow<=1 && Math.abs(result.dpr-ratio)<.001,JSON.stringify({label,ratio,result}));
          report.pages.push({label,ratio,width:result.width,overflow:result.overflow});
        }
      }
      fs.writeFileSync(path.join(destination,host+'-八页缩放.json'),JSON.stringify(report,null,2));
      console.log(host,report.pages.length+' page/scale combinations passed');return;
    }
    if(mode==='floating') {
      report.popup=await checkFloatingGlass(app);
      await app.client.send('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});
      await app.click('.nav-button[aria-label="设置与备份"]');
      await app.until(()=>getComputedStyle(document.querySelector('.wallpaper-stage')).display==='none');
      assert.equal(await app.run(()=>getComputedStyle(document.querySelector('.reminder-presets input')).appearance),'auto');
      await tap(app,'.picker-trigger[aria-label="启动默认页面"]');
      await app.until(()=>!!document.querySelector('.picker-position:not([inert]) [role=option]'));
      await key(app.client,'keyDown','ArrowDown','ArrowDown',40);await key(app.client,'keyUp','ArrowDown','ArrowDown',40);
      await app.until(()=>getComputedStyle(document.querySelector('.picker-item[data-highlighted]')).outlineStyle==='solid');
      await key(app.client,'keyDown','Escape','Escape',27);await key(app.client,'keyUp','Escape','Escape',27);
      await app.until(()=>document.activeElement?.getAttribute('aria-label')==='启动默认页面');
      report.forcedColors={nativeCheckbox:true,keyboardHighlight:true,focusRestored:true};
      fs.writeFileSync(path.join(destination,host+'-floating.json'),JSON.stringify(report,null,2));console.log(host,report.popup);return;
    }
    if (mode !== 'perf') {
      for (const dpr of [1, 1.25, 1.5, 2]) {
        await app.client.send('Emulation.setDeviceMetricsOverride', {
          width: 1160,
          height: 775,
          deviceScaleFactor: dpr,
          mobile: false,
        });
        await app.until((v) => Math.abs(devicePixelRatio - v) < 0.001, dpr);
        await sleep(130);
        const shot = await app.shot();
        assert(Math.abs(shot[0] - 1160 * dpr) <= 1);
        (report.scales ??= []).push({ dpr, raster: shot });
      }
      await app.client.send('Emulation.clearDeviceMetricsOverride');
      await sleep(200);
      await app.click('.nav-button[aria-label="设置与备份"]');
      await tap(app, '.picker-trigger[aria-label="启动默认页面"]');
      await app.until(() => !!document.querySelector('.picker-popup [role=option]'));
      await app.shot(path.join(destination, host + '-选择菜单.png'));
      await key(app.client, 'keyDown', 'ArrowDown', 'ArrowDown', 40);
      await key(app.client, 'keyUp', 'ArrowDown', 'ArrowDown', 40);
      await key(app.client, 'keyDown', 'Escape', 'Escape', 27);
      await key(app.client, 'keyUp', 'Escape', 'Escape', 27);
      await app.until(
        () =>
          document
            .querySelector('.picker-trigger[aria-label="启动默认页面"]')
            ?.getAttribute('aria-expanded') === 'false' &&
          !document.querySelector('.picker-position:not([hidden]):not([inert]) .picker-popup') &&
          document.activeElement?.getAttribute('aria-label') === '启动默认页面'
      );
      await app.click('.nav-button[aria-label="今日总览"]');
      report.themeInputs = await themeInputs(app);
      report.popup = await checkFloatingGlass(app);
      if (host === 'webview2') report.video = await record(app);
      await app.click('.nav-button[aria-label="今日总览"]');
      await opticalGrid(app, report);
      await app.click('[aria-label="快捷外观"]');
      await app.click('.appearance-popover button', '高山湖泊');
      await app.click('[aria-label="关闭外观"]');
      if (host === 'electron') await app.client.send('Page.reload');
      await app.until(
        () =>
          document.querySelector('.wallpaper-art img')?.naturalWidth &&
          document.documentElement.dataset.wallOptics === 'on'
      );
    }
    if (host === 'webview2') {
      await sleep(450);
      report.scroll = await measure(app, 'scroll');
      await app.run(() => (document.querySelector('main').scrollTop = 0));
      await sleep(250);
      report.menuTheme = await measure(app, 'interaction');
    }
    fs.writeFileSync(path.join(destination, host + '-optics.json'), JSON.stringify(report, null, 2));
    console.log(host, report);
  } finally {
    await app.close();
  }
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (path.dirname(temp) === release && path.basename(temp).startsWith('.qa-optics-'))
      await fs.promises.rm(temp, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
  });
