const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { waitFor, connect, evaluate, sleep } = require('./desktop-driver');
const exec = promisify(execFile);

async function native(file, args) {
  const { stdout } = await exec(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, file), ...args.map(String)],
    { windowsHide: true, timeout: 22000 }
  );
  return stdout.trim();
}
async function desktop(data, options = {}) {
  const portServer = net.createServer();
  await new Promise((resolve) => portServer.listen(0, '127.0.0.1', resolve));
  const port = portServer.address().port;
  await new Promise((resolve) => portServer.close(resolve));
  const executable = path.resolve(
    options.electron
      ? 'release/legacy-electron/win-unpacked/我的工作台.exe'
      : 'release/webview2-x64/我的工作台.exe'
  );
  const args = options.electron
    ? ['--remote-debugging-port=' + port]
    : ['--data-dir=' + data, '--test-port=' + port];
  const child = spawn(executable, [...args, ...(options.args || [])], {
    stdio: 'ignore',
    env: {
      ...process.env,
      WORKBENCH_USER_DATA_DIR: data,
      WORKBENCH_LEGACY_USER_DATA_DIR: options.legacy ?? path.join(data, 'no-legacy'),
    },
  });
  let client;
  try {
    const base = 'http://127.0.0.1:' + port;
    const page = await waitFor(
      async () =>
        (await (await fetch(base + '/json/list', { signal: AbortSignal.timeout(700) })).json()).find(
          (p) => p.type === 'page' && (p.url.endsWith('/index.html') || p.url.startsWith('file:'))
        ),
      'isolated desktop',
      25000
    );
    client = await connect(page.webSocketDebuggerUrl);
    const run = (fn, ...args) => evaluate(client, '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
    const until = (fn, ...args) => waitFor(() => run(fn, ...args), fn.toString().slice(0, 115), 11000);
    await until(() => !!document.querySelector('.page-container') && !!window.electronAPI);
    if (
      path.resolve(await run(async () => (await electronAPI.settings.get()).data_directory)) !==
      path.resolve(data)
    )
      throw Error('Invalid isolated profile');
    const shot = async (name) => {
      const { data: png } = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      const b = Buffer.from(png, 'base64');
      if (name) fs.writeFileSync(name, b);
      return [b.readUInt32BE(16), b.readUInt32BE(20)];
    };
    const click = (selector, text = '') =>
      until(
        (s, t) => {
          const el = [...document.querySelectorAll(s)].find(
            (x) => !x.disabled && x.getClientRects().length && (!t || x.textContent.trim() === t)
          );
          if (el) {
            el.click();
            return true;
          }
        },
        selector,
        text
      );
    const win = (action, ...args) => native('verify-window.ps1', [child.pid, action, ...args]);
    const graphics = async () => {
      const version = await (await fetch(base + '/json/version')).json();
      const browser = await connect(version.webSocketDebuggerUrl);
      try {
        const {gpu} = await browser.send('SystemInfo.getInfo');
        const features = ['gpu_compositing','rasterization','webgl','webgl2','video_decode'];
        return {runtime:version.Browser, renderer:gpu.auxAttributes.glRenderer,
          features:Object.fromEntries(features.map(name => [name, gpu.featureStatus[name]]))};
      } finally { browser.close(); }
    };
    const display = async () => ({
      ...JSON.parse(await native('measure-display.ps1', [child.pid])),
      ...(await run(() => ({
        dpr: devicePixelRatio,
        cssWidth: innerWidth,
        cssHeight: innerHeight,
        zoom: visualViewport.scale,
      }))),
      capture: await shot(),
    });
    const close = async () => {
      client.close();
      if (child.exitCode === null && child.signalCode === null) {
        await win('close').catch(() => {});
        try {
          await waitFor(
            () => child.exitCode !== null || child.signalCode !== null,
            'close isolated desktop',
            5000
          );
        } catch {
          child.kill();
          await sleep(750);
        }
      }
    };
    return { run, until, client, click, shot, win, display, graphics, close, child };
  } catch (error) {
    client?.close();
    child.kill();
    throw error;
  }
}
module.exports = { desktop, native };
