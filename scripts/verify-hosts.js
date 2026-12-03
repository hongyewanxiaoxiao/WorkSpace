// Runs each packaged host against the same disposable profile in both launch orders.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { desktop, native } = require('./upgrade-driver');
const { waitFor } = require('./desktop-driver');

const release = fs.realpathSync('release');
const root = fs.mkdtempSync(path.join(release, '.qa-hosts-'));
const hash = file => require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function busyWindow(data, electron) {
  const directory = electron ? 'legacy-electron/win-unpacked' : 'webview2-x64';
  const child = spawn(path.join(release, directory, '我的工作台.exe'), ['--data-dir=' + data], {
    env: {...process.env, WORKBENCH_USER_DATA_DIR: data, WORKBENCH_LEGACY_USER_DATA_DIR: path.join(root, 'empty')},
    stdio: 'ignore',
  });
  try {
    await native('verify-window.ps1', [child.pid, 'busyDialog']);
    await waitFor(() => child.exitCode !== null, 'conflicting instance exits');
    assert.equal(child.exitCode, 1);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}

async function main() {
  const data = path.join(root, 'profile');
  for (const electron of [false, true]) {
    const app = await desktop(data, {electron});
    try {
      if (!electron) {
        await app.run(() => document.querySelector('.skip-content').focus());
        for (const type of ['keyDown','keyUp']) await app.client.send('Input.dispatchKeyEvent', {
          type, key:'Enter', code:'Enter', windowsVirtualKeyCode:13, nativeVirtualKeyCode:13,
          ...(type === 'keyDown' ? {text:'\r'} : {}),
        });
        await app.until(() => document.activeElement?.id === 'main-content' && location.hash === '#main-content');
        // This calls the native host and the database through separate transports.
        assert(await app.run(() => Promise.race([
          electronAPI.settings.update({launch_at_startup:true}).then(() => true),
          new Promise(resolve => setTimeout(() => resolve(false), 2500)),
        ])), 'native request should complete after same-document navigation');
        await app.until(async () => !!(await electronAPI.settings.get()).launch_at_startup);
      }
      await app.run(e => electronAPI.notes.save({title:'桌面写入 ' + e, content:'持久化验收'}), electron);
      const bytes = hash(path.join(data, 'workbench.db'));
      await busyWindow(data, !electron);
      assert.equal(hash(path.join(data, 'workbench.db')), bytes);
    } finally { await app.close(); }
  }
  const check = await desktop(data);
  const media = 'wall-' + 'c'.repeat(32) + '.png';
  const picture = fs.readFileSync(path.join(__dirname, '../build/icon.png'));
  try {
    const notes = await check.run(async () => (await electronAPI.notes.getAll()).filter(n => n.title.startsWith('桌面写入 ')));
    assert.deepEqual(notes.map(n => n.title).sort(), ['桌面写入 false','桌面写入 true']);
    fs.writeFileSync(path.join(data, 'backgrounds', media), picture);
    await check.run(wallpaper => electronAPI.settings.update({wallpaper}), media);
  } finally { await check.close(); }
  console.log('✓ 两宿主双向排他，以及正常退出后交接；跳过导航后原生调用、关闭应答与笔记重启读取');

  const migrated = path.join(root, 'migrated'), oldPicture = Buffer.concat([picture, Buffer.from('prior content')]);
  fs.mkdirSync(path.join(migrated, 'backgrounds'), {recursive:true});
  fs.writeFileSync(path.join(migrated, 'backgrounds', media), oldPicture);
  const fresh = await desktop(migrated, {legacy:data});
  try {
    const name = await fresh.run(async () => (await electronAPI.settings.get()).wallpaper);
    assert.notEqual(name, media);
    assert.deepEqual(fs.readFileSync(path.join(migrated, 'backgrounds', name)), picture);
    assert.deepEqual(fs.readFileSync(path.join(migrated, 'backgrounds', media)), oldPicture);
    await fresh.until(() => !!document.querySelector('.wallpaper-art img')?.naturalWidth);
  } finally { await fresh.close(); }
  console.log('✓ 旧目录数据库及其自定义壁纸首次迁移，同名文件各自保留并正确显示');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (path.dirname(root) === release && path.basename(root).startsWith('.qa-hosts-'))
    await fs.promises.rm(root, {recursive:true,force:true,maxRetries:12,retryDelay:250});
});
