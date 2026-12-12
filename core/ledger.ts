import type { DatabaseManager } from './db/database';
import { isDateYMD } from './lib/lunar';
import {
  accountColors,
  accountIcons,
  accountKinds,
  maxCents,
  type AccountInput,
  type EntryInput,
  type Book,
} from './finance';

type Register = (channel: string, handler: (...args: any[]) => Promise<unknown>) => void;
const ok = { success: true };
function text(value: unknown, limit: number, needed = false): string {
  if (typeof value !== 'string' || value.trim().length > limit || (needed && !value.trim()))
    throw new Error('请检查名称或文字长度');
  return value.trim();
}
function cents(value: unknown, minimum: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum || value > maxCents)
    throw new Error('金额无效或超限');
  return value === 0 ? 0 : value;
}
function checkMonth(value: unknown) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value)) throw new Error('预算月份无效');
}
function checkDay(day: unknown) {
  if (!isDateYMD(day) || day[0] === '0') throw new Error('请输入有效的账单日期');
}
function checkTotal(total: number) {
  if (!Number.isSafeInteger(total)) throw new Error('账本金额合计超出精确计算范围');
}

export function validateLedgerBackup(records: (sql: string) => Iterable<unknown[]>) {
  let total = 0;
  for (const [opening, limit] of records('SELECT opening_cents,limit_cents FROM finance_accounts')) {
    total += Math.abs(cents(opening, -maxCents));
    cents(limit, 0);
  }
  for (const [amount, day] of records('SELECT amount_cents,day FROM finance_transactions')) {
    total += cents(amount, 1);
    checkDay(day);
  }
  for (const [month, budget] of records('SELECT month,amount_cents FROM finance_budgets')) {
    checkMonth(month);
    cents(budget, 1);
  }
  checkTotal(total);
}

export function registerLedger(db: DatabaseManager, handle: Register) {
  const existing = (table: 'finance_accounts' | 'finance_transactions', id: string) => {
    const row = db.query(`SELECT * FROM ${table} WHERE id=?`, [id])[0];
    if (!row) throw new Error('记录已不存在，请刷新后重试');
    return row;
  };
  handle(
    'ledger:get',
    async (): Promise<Book> => ({
      accounts: db.query(`WITH changes AS (
      SELECT account_id AS id, CASE kind WHEN 'income' THEN amount_cents ELSE -amount_cents END AS delta FROM finance_transactions
      UNION ALL SELECT to_account_id, amount_cents FROM finance_transactions WHERE kind='transfer'
    ), balances AS (SELECT id,SUM(delta) AS delta FROM changes GROUP BY id)
    SELECT a.*, a.opening_cents+COALESCE(b.delta,0) AS balance_cents FROM finance_accounts a LEFT JOIN balances b ON a.id=b.id
    ORDER BY a.archived,a.rowid`),
      entries: db.query('SELECT * FROM finance_transactions ORDER BY day DESC,rowid DESC'),
      categories: db.query('SELECT * FROM finance_categories ORDER BY name'),
      budgets: db.query('SELECT * FROM finance_budgets ORDER BY month'),
    })
  );
  function checkChange(extra: number) {
    const [row] = db.query(`SELECT (SELECT COALESCE(SUM(ABS(opening_cents)),0) FROM finance_accounts)
      + (SELECT COALESCE(SUM(amount_cents),0) FROM finance_transactions) AS total`);
    checkTotal(row.total + extra);
  }
  handle('ledger:account', async (id: string | null, a: AccountInput) => {
    if (!a || typeof a !== 'object') throw new Error('账户信息无效');
    if (id !== null && (typeof id !== 'string' || !id)) throw new Error('记录已不存在，请刷新后重试');
    const previous = id === null ? null : existing('finance_accounts', id);
    if (
      !Object.prototype.hasOwnProperty.call(accountKinds, a.kind) ||
      !accountIcons.some((i) => i === a.icon) ||
      !accountColors.some((c) => c === a.color)
    )
      throw new Error('请选择有效的账户类型、图标和颜色');
    if (typeof a.last_four !== 'string' || !/^(?:\d{4})?$/.test(a.last_four) || ![0, 1].includes(a.included) || ![0, 1].includes(a.archived))
      throw new Error('账户标记或卡号后四位无效');
    const opening = cents(a.opening_cents, -maxCents);
    checkChange(Math.abs(opening) - Math.abs(previous?.opening_cents ?? 0));
    const key = id ?? crypto.randomUUID();
    db.run(
      `INSERT INTO finance_accounts(id,name,kind,icon,color,opening_cents,limit_cents,included,archived,last_four,note)
      VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,icon=excluded.icon,
      color=excluded.color,opening_cents=excluded.opening_cents,limit_cents=excluded.limit_cents,included=excluded.included,
      archived=excluded.archived,last_four=excluded.last_four,note=excluded.note`,
      [
        key,
        text(a.name, 80, true),
        a.kind,
        a.icon,
        a.color,
        opening,
        cents(a.limit_cents, 0),
        a.included,
        a.archived,
        a.last_four,
        text(a.note, 1000),
      ]
    );
    return { ...ok, id: key };
  });
  handle('ledger:entry', async (id: string | null, item: EntryInput) => {
    if (!item || typeof item !== 'object') throw new Error('账单信息无效');
    if (id !== null && (typeof id !== 'string' || !id)) throw new Error('记录已不存在，请刷新后重试');
    const prior = id === null ? null : existing('finance_transactions', id);
    if (!['income', 'expense', 'transfer'].includes(item.kind)) throw new Error('账单类型无效');
    const day = text(item.day, 10, true);
    checkDay(day);
    const transfer = item.kind === 'transfer';
    if (transfer && (!item.to_account_id || item.to_account_id === item.account_id))
      throw new Error('转入与转出须为不同账户');
    for (const key of (transfer ? ['account_id', 'to_account_id'] : ['account_id']) as (
      | 'account_id'
      | 'to_account_id'
    )[]) {
      if (existing('finance_accounts', item[key]!).archived && prior?.[key] !== item[key])
        throw new Error('归档账户不能新增流水');
    }
    const category = transfer ? '' : text(item.category, 40, true);
    const amount = cents(item.amount_cents, 1);
    checkChange(amount - (prior?.amount_cents ?? 0));
    const key = id ?? crypto.randomUUID();
    db.runBatch([
      ...(category
        ? [
            ['INSERT OR IGNORE INTO finance_categories(kind,name) VALUES(?,?)', [item.kind, category]] as [
              string,
              any[],
            ],
          ]
        : []),
      [
        `INSERT INTO finance_transactions(id,kind,account_id,to_account_id,amount_cents,day,category,merchant,note)
        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,account_id=excluded.account_id,
        to_account_id=excluded.to_account_id,amount_cents=excluded.amount_cents,day=excluded.day,category=excluded.category,
        merchant=excluded.merchant,note=excluded.note`,
        [
          key,
          item.kind,
          item.account_id,
          transfer ? item.to_account_id : null,
          amount,
          day,
          category,
          text(item.merchant, 100),
          text(item.note, 1000),
        ],
      ],
    ]);
    return { ...ok, id: key };
  });
  handle('ledger:delete', async (id: string) => {
    db.run('DELETE FROM finance_transactions WHERE id=?', [id], true);
    return ok;
  });
  handle('ledger:budget', async (month: string, amount: number) => {
    checkMonth(month);
    if (cents(amount, 0) === 0) db.run('DELETE FROM finance_budgets WHERE month=?', [month]);
    else
      db.run(
        'INSERT INTO finance_budgets VALUES(?,?) ON CONFLICT(month) DO UPDATE SET amount_cents=excluded.amount_cents',
        [month, amount]
      );
    return ok;
  });
}
