const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createWorkbenchAPI } = require('../dist-electron/core/api');
const { registerHandlers } = require('../dist-electron/core/handlers');
const { monthSummary, parseCents } = require('../dist-electron/core/finance');

async function verifyLedger(db, dir) {
  const handlers = new Map();
  registerHandlers(
    db,
    (name, handler) => handlers.set(name, handler),
    {},
    () => {}
  );
  const api = createWorkbenchAPI({ invoke: (channel, ...args) => handlers.get(channel)(...args), onBeforeClose: () => () => {} });
  const saved = path.join(dir, 'before-ledger.db');
  assert(db.exportBackup(saved).success);
  const a = {
    kind: 'debit',
    name: '验收储蓄卡',
    icon: 'bank',
    color: 'blue',
    opening_cents: 10000,
    limit_cents: 0,
    included: 1,
    archived: 0,
    last_four: '1234',
    note: '',
  };
  const from = (await api.ledger.saveAccount(null, a)).id;
  const to = (
    await api.ledger.saveAccount(null, {
      ...a,
      kind: 'credit',
      name: '验收信用卡',
      opening_cents: -1500,
      limit_cents: 100000,
    })
  ).id;
  const base = {
    kind: 'expense',
    account_id: from,
    to_account_id: null,
    day: '2024-02-29',
    amount_cents: parseCents('0.10'),
    category: '餐饮',
    merchant: '验收商户',
    note: '验收备注',
  };
  const before = monthSummary(await api.ledger.get(), '2024-02');
  const item = (await api.ledger.saveEntry(null, base)).id;
  await api.ledger.saveEntry(null, {
    ...base,
    kind: 'income',
    amount_cents: parseCents('0.20'),
    category: '自定义收入',
  });
  const transfer = (
    await api.ledger.saveEntry(null, { ...base, kind: 'transfer', to_account_id: to, amount_cents: 1200 })
  ).id;
  const check = async (x, y, inc, exp) => {
    const b = await api.ledger.get(),
      s = monthSummary(b, '2024-02');
    assert.equal(b.accounts.find((a) => a.id === from).balance_cents, x);
    assert.equal(b.accounts.find((a) => a.id === to).balance_cents, y);
    assert.equal(s.income - before.income, inc);
    assert.equal(s.expense - before.expense, exp);
    assert.equal(s.net - before.net, inc - exp);
    assert.equal(s.assets - before.assets, x - 10000);
  };
  await check(8810, -300, 20, 10);
  await api.ledger.saveEntry(transfer, {
    ...base,
    kind: 'transfer',
    account_id: to,
    to_account_id: from,
    amount_cents: 19,
  });
  await check(10029, -1519, 20, 10);
  await api.ledger.deleteEntry(transfer);
  await check(10010, -1500, 20, 10);
  await api.ledger.saveEntry(item, { ...base, amount_cents: 30 });
  await check(9990, -1500, 20, 30);
  await assert.rejects(() => api.ledger.saveEntry(null, { ...base, kind: 'transfer', to_account_id: from }));
  await assert.rejects(() => api.ledger.saveEntry(null, { ...base, amount_cents: 0.01 }));
  await assert.rejects(() => api.ledger.saveEntry(null, { ...base, day: '2025-02-29' }));
  await api.ledger.saveAccount(from, { ...a, archived: 1 });
  await assert.rejects(() => api.ledger.saveEntry(null, base), /归档/);
  await api.ledger.saveEntry(item, { ...base, amount_cents: 31 });
  await check(9989, -1500, 20, 31);
  await api.ledger.setBudget('2024-02', 12345);
  await api.settings.update({ finance_private: true, glass_blur: 24, theme: 'dark', lightweight: true });
  await assert.rejects(() => api.settings.update({ glass_blur: 500 }));
  assert((await api.search.global('验收商户')).some((x) => x.id === 'entry/' + item));
  assert((await api.search.global('验收储蓄卡')).some((x) => x.id === 'account/' + from));
  const restore = path.join(dir, 'ledger.db'),
    book = await api.ledger.get();
  assert(db.exportBackup(restore).success);
  assert(db.resetAllData().success);
  assert.deepEqual(await api.ledger.get(), { accounts: [], entries: [], budgets: [], categories: [] });
  assert(db.restoreBackup(restore).success);
  assert.deepEqual(await api.ledger.get(), book);
  const settings = await api.settings.get();
  assert(
    settings.finance_private &&
      settings.lightweight &&
      settings.glass_blur === 24 &&
      settings.theme === 'dark'
  );
  assert.equal(book.budgets.find((b) => b.month === '2024-02').amount_cents, 12345);
  assert(book.categories.some((c) => c.name === '自定义收入'));
  const old = Buffer.from(fs.readFileSync(db.getDbPath())),
    rename = fs.renameSync;
  fs.renameSync = (fromPath, dest) => {
    if (dest === db.getDbPath()) throw Error('ledger-write-failure');
    return rename(fromPath, dest);
  };
  try {
    await assert.rejects(() => api.ledger.deleteEntry(item), /ledger-write-failure/);
    assert.deepEqual(await api.ledger.get(), book);
    assert(fs.readFileSync(db.getDbPath()).equals(old));
  } finally {
    fs.renameSync = rename;
  }
  db.run(`INSERT INTO finance_accounts (id,name,kind,icon,color,opening_cents)
    VALUES ('demo_wallet','旧版示例账户','wallet','wallet','blue',0)`);
  await api.ledger.saveEntry(null, { ...base, account_id: 'demo_wallet' });
  assert(db.clearDemoData().success);
  const cleaned = await api.ledger.get();
  assert(cleaned.accounts.every((a) => !a.id.startsWith('demo_')));
  assert(cleaned.entries.every((e) => !e.id.startsWith('demo_')));
  assert.equal(db.query('PRAGMA foreign_key_check').length, 0);
  assert(cleaned.entries.some((e) => e.account_id === 'kept_demo_wallet'));
  assert(db.restoreBackup(saved).success);
  console.log('✓ 记账：分币、信用负债、转账与修改/删除、归档、搜索、预算、隐私与外观、恢复和写入回滚');
}
module.exports = { verifyLedger };
