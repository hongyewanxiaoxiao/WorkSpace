export const accountKinds = {
  wechat: '微信',
  alipay: '支付宝',
  debit: '储蓄卡',
  credit: '信用账户',
  cash: '现金',
  other: '其他',
} as const;
export type AccountKind = keyof typeof accountKinds;
export type EntryKind = 'expense' | 'income' | 'transfer';
export const entryLabels = { expense: '支出', income: '收入', transfer: '转账' };
export const categories = {
  expense: ['餐饮', '交通', '购物', '住房水电', '娱乐', '医疗', '人情礼金', '学习数码', '其他支出'],
  income: ['工资', '奖金', '理财', '兼职', '报销/退款', '其他收入'],
};
export const accountColors = ['jade', 'blue', 'violet', 'rose', 'amber', 'slate'] as const;
export const accountIcons = ['wallet', 'bank', 'card', 'cash', 'coin'] as const;
export interface AccountInput {
  name: string;
  kind: AccountKind;
  icon: string;
  color: string;
  opening_cents: number;
  limit_cents: number;
  included: number;
  archived: number;
  note: string;
  last_four: string;
}
export interface Account extends AccountInput {
  id: string;
  balance_cents: number;
}
export interface EntryInput {
  kind: EntryKind;
  account_id: string;
  to_account_id: string | null;
  amount_cents: number;
  day: string;
  category: string;
  merchant: string;
  note: string;
}
export interface Entry extends EntryInput {
  id: string;
}
export interface Book {
  accounts: Account[];
  entries: Entry[];
  categories: { kind: 'expense' | 'income'; name: string }[];
  budgets: { month: string; amount_cents: number }[];
}
export const emptyBook: Book = { accounts: [], entries: [], categories: [], budgets: [] };
export const maxCents = 99_999_999_999;
export function parseCents(text: string): number {
  const match = /^(-?)(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) throw new Error('请输入金额，最多九位整数和两位小数');
  const cents = (match[1] ? -1 : 1) * (Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0')));
  return cents === 0 ? 0 : cents;
}
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
export function money(cents: number, hidden: boolean) {
  return hidden ? '****' : currency.format(cents / 100);
}
export function monthSummary(book: Book, month: string) {
  let income = 0,
    expense = 0,
    assets = 0,
    net = 0;
  for (const a of book.accounts)
    if (a.included) {
      net += a.balance_cents;
      assets += Math.max(0, a.balance_cents);
    }
  for (const row of book.entries)
    if (row.day.startsWith(month)) {
      if (row.kind === 'income') income += row.amount_cents;
      if (row.kind === 'expense') expense += row.amount_cents;
    }
  return {
    income,
    expense,
    assets,
    net,
    balance: income - expense,
    budget: book.budgets.find((b) => b.month === month)?.amount_cents ?? 0,
  };
}
