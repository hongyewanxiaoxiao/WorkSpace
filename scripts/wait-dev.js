const http = require('http');
const { spawn } = require('child_process');
const path = require('path');

function checkServer() {
  return new Promise((resolve) => {
    const req = http.get('http://localhost:5173', (res) => {
      resolve(true);
    });
    req.on('error', () => {
      resolve(false);
    });
    req.end();
  });
}

async function start() {
  console.log('等待 Vite 开发服务启动...');
  let ready = false;
  for (let i = 0; i < 30; i++) {
    ready = await checkServer();
    if (ready) break;
    await new Promise((r) => setTimeout(r, 500));
  }

  if (!ready) {
    console.error('Vite 服务未在预期时间内启动');
    process.exit(1);
  }

  console.log('Vite 服务就绪，正在启动 Electron...');
  const electronBin = require('electron');
  const child = spawn(electronBin, ['.'], {
    stdio: 'inherit',
    env: { ...process.env, VITE_DEV_SERVER_URL: 'http://localhost:5173' },
  });

  child.on('close', (code) => {
    process.exit(code || 0);
  });
}

start();
