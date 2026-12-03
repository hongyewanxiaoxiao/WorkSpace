const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { desktop } = require('./upgrade-driver');
const { waitFor } = require('./desktop-driver');

const dialog = '.wallpaper-crop-dialog[role="dialog"]';
const preview = dialog + ' .wallpaper-crop-preview';
const appearance = '.appearance-popover[role="dialog"]';

const settings = app => app.run(() => electronAPI.settings.get());
const range = (app, label, value) => app.run((label, value) => {
  const panel = document.querySelector('.wallpaper-crop-dialog[role="dialog"]') ?? document.querySelector('.appearance-popover[role="dialog"]');
  const input = panel.querySelector(`input[aria-label="${label}"]`);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, String(value));
  input.dispatchEvent(new Event('input', { bubbles: true }));
}, label, value);

async function importImage(app, file) {
  await app.click(appearance + ' button', '导入图片或视频');
  await app.win('file', file);
  await app.until(selector => {
    const dlg = document.querySelector(selector);
    return dlg?.querySelector('img').naturalWidth && dlg.getAnimations().length === 0;
  }, dialog);
}

function region(app, editing) {
  return app.run(editing => {
    const frame = document.querySelector(editing ? '.wallpaper-crop-preview' : '.wallpaper-stage');
    const art = frame.querySelector(editing ? '.wallpaper-crop-art' : '.wallpaper-art');
    const img = art.querySelector('img');
    const view = frame.getBoundingClientRect(), area = art.getBoundingClientRect();
    const css = getComputedStyle(img);
    const zoom = Number(css.scale === 'none' ? 1 : css.scale);
    const [x, y] = css.objectPosition.split(' ').map(v => parseFloat(v) / 100);
    const k = zoom * Math.max(area.width / img.naturalWidth, area.height / img.naturalHeight);
    const w = k * img.naturalWidth, h = k * img.naturalHeight;
    return { x: (view.left - area.left + (w - area.width) * x) / w,
      y: (view.top - area.top + (h - area.height) * y) / h, w: view.width / w, h: view.height / h, zoom };
  }, editing);
}

async function verifyCrop(app, profile, file) {
  const files = () => fs.readdirSync(path.join(profile, 'backgrounds'));
  const initial = await settings(app);
  await app.click('[aria-label="快捷外观"]');
  await range(app, '壁纸模糊', 14);
  await app.until(async () => (await electronAPI.settings.get()).wallpaper_blur === 14);
  await importImage(app, file);
  assert.equal((await settings(app)).wallpaper, initial.wallpaper);
  assert.equal(files().filter(name => name.startsWith('draft-')).length, 1);
  await app.click(dialog + ' button', '取消');
  await waitFor(() => files().every(name => !name.startsWith('draft-')), 'canceled preview removed');
  assert.equal((await settings(app)).wallpaper, initial.wallpaper);

  await importImage(app, file);
  await range(app, '缩放', 185);
  const originalFraming = await region(app, true);
  const start = await app.run(selector => {
    const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  }, preview);
  await app.client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...start, button: 'left', buttons: 1, clickCount: 1 });
  await app.client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: start.x + 125, y: start.y - 75, button: 'left', buttons: 1 });
  await app.until(() => Number(document.querySelector('input[aria-label="水平位置"]').value) < 49);
  await app.client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: start.x + 125, y: start.y - 75, button: 'left', buttons: 0, clickCount: 1 });
  const moved = await region(app, true);
  assert(moved.x < originalFraming.x - 0.02 && moved.y > originalFraming.y + 0.025 && moved.zoom === 1.85, JSON.stringify(moved));
  for (const type of ['keyDown', 'keyUp'])
    await app.client.send('Input.dispatchKeyEvent', { type, key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  const measuredPreview = await region(app, true);
  assert(measuredPreview.x > moved.x, 'arrow key pans the focused crop');

  await app.click(dialog + ' button', '应用裁切');
  const applied = await app.until(async () => {
    const s = await electronAPI.settings.get();
    return document.querySelector('.wallpaper-art img')?.naturalWidth && s.wallpaper_crop && { name: s.wallpaper, crop: s.wallpaper_crop };
  });
  await app.until(() => document.querySelector('.wallpaper-stage').dataset.preset === 'local');
  const rendered = await region(app, false);
  const error = Math.max(...['x', 'y', 'w', 'h'].map(key => Math.abs(measuredPreview[key] - rendered[key])));
  assert(error < 0.004, `preview and wallpaper framing diverged ${error}`);
  const shaderCrop = await app.until(zoom => {
    const gl = document.querySelector('.wallpaper-optics').getContext('webgl2');
    const program = gl?.getParameter(gl.CURRENT_PROGRAM);
    const uniform = program && gl.getUniformLocation(program, 'crop');
    const value = uniform && Array.from(gl.getUniform(program, uniform));
    return value && Math.abs(value[2] - zoom) < 0.00001 && value;
  }, applied.crop.zoom);
  assert(shaderCrop.every((n, index) => Math.abs(n - [applied.crop.x, applied.crop.y, applied.crop.zoom][index]) < 0.00001));
  assert.deepEqual(fs.readFileSync(path.join(profile, 'backgrounds', applied.name)), fs.readFileSync(file));
  await app.click(appearance + ' button', '重新裁切');
  await app.until(selector => document.querySelector(selector + ' img')?.naturalWidth > 0, dialog);
  await app.click(dialog + ' button', '恢复默认取景');
  await app.until(selector => document.querySelector(selector + ' input[aria-label="缩放"]').value === '100', dialog);
  await app.click(dialog + ' button', '取消');
  assert.deepEqual((await settings(app)).wallpaper_crop, applied.crop);
  await app.click(appearance + ' button', '重新裁切');
  await app.until(selector => document.querySelector(selector + ' input[aria-label="缩放"]')?.disabled === false, dialog);
  await range(app, '缩放', 160);
  await app.click(dialog + ' button', '应用裁切');
  await app.until(async () => (await electronAPI.settings.get()).wallpaper_crop.zoom === 1.6);
  const edited = await settings(app);
  assert.equal(edited.wallpaper, applied.name);
  assert.deepEqual(files(), [applied.name]);
  return { applied, edited: edited.wallpaper_crop, error, shaderCrop, originalPreserved: true, resetAndCancel: true };
}

(async () => {
  const host = process.argv[2] ?? 'webview2';
  const root = fs.mkdtempSync(path.join(fs.realpathSync(process.argv[3] ?? 'release'), `crop-${host}-`));
  const profile = path.join(root, 'profile');
  const fixture = path.join(root, 'wide.png');
  const options = { electron: host === 'electron' };
  const app = await desktop(profile, options);
  let result;
  try {
    await app.client.send('Page.bringToFront');
    const image = await app.run(() => {
      const c = document.createElement('canvas');
      c.width = 1800; c.height = 840;
      const ctx = c.getContext('2d');
      ['#c04737','#115e87','#498b4e','#514275','#bf7b32','#ebe9f0'].forEach((color, index) => {
        ctx.fillStyle = color;
        ctx.fillRect(index * 300, 0, 300, c.height);
      });
      return c.toDataURL().split(',')[1];
    });
    fs.writeFileSync(fixture, Buffer.from(image, 'base64'));
    result = await verifyCrop(app, profile, fixture);
  } finally { await app.close(); }
  const staleDraft = path.join(profile, 'backgrounds', 'draft-' + '4'.repeat(32) + '.png');
  fs.copyFileSync(fixture, staleDraft);
  const reopened = await desktop(profile, options);
  try {
    assert.deepEqual((await settings(reopened)).wallpaper_crop, result.edited);
    assert(!fs.existsSync(staleDraft), 'abandoned preview was not cleaned up');
  }
  finally { await reopened.close(); }
  console.log(JSON.stringify({ host, ...result, persistedAfterRestart: true }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
