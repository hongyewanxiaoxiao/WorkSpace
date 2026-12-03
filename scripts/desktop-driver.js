const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(work, description, timeout = 9000) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await work();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await sleep(65);
  }
  throw new Error(`等待超时：${description}${lastError ? ' / ' + lastError.message : ''}`);
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('调试连接失败')), { once: true });
  });
  let serial = 0;
  const pending = new Map();
  const listeners = new Map();
  socket.addEventListener('message', event => {
    const response = JSON.parse(event.data);
    if(response.method) { for(const fn of listeners.get(response.method) ?? []) fn(response.params); return; }
    const job = pending.get(response.id);
    if (!job) return;
    pending.delete(response.id);
    if (response.error) job.reject(new Error(response.error.message));
    else job.resolve(response.result);
  });
  socket.addEventListener('close', () => {
    for (const job of pending.values()) job.reject(new Error('调试连接已关闭'));
    pending.clear();
  });
  return {
    close: () => socket.close(),
    on: (event,fn) => {
      if(!listeners.has(event)) listeners.set(event,new Set());
      const callbacks=listeners.get(event);callbacks.add(fn);return ()=>callbacks.delete(fn);
    },
    send: (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++serial;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    }),
  };
}

async function evaluate(client, expression) {
  const result = await client.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}

module.exports = { sleep, waitFor, connect, evaluate };
