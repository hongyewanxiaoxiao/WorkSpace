import { Picker } from '../components/common/Picker';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Building2,
  CircleDollarSign,
  CreditCard,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  accountKinds,
  categories,
  entryLabels,
  money,
  monthSummary,
  type Account,
  type Entry,
} from '../../core/finance';
import { useWorkbench } from '../contexts/WorkbenchContext';
import { AccountEditor, BudgetEditor, EntryEditor } from '../ledger/Editors';
import { Budget, Insights, PrivacyButton } from '../ledger/Insights';
import { ConfirmModal } from '../components/common/ConfirmModal';
const icons = { wallet: Wallet, bank: Building2, card: CreditCard, cash: Banknote, coin: CircleDollarSign };
type Editor = { kind: 'entry'; row?: Entry } | { kind: 'account'; row?: Account } | { kind: 'budget' } | null;
export function LedgerPage() {
  const { book, refreshBook, settings, today, recordTarget, consumeRecordTarget, showToast } = useWorkbench();
  const [tab, setTab] = useState('entries'),
    [month, setMonth] = useState(today.slice(0, 7)),
    [editor, setEditor] = useState<Editor>(null);
  const [source, setSource] = useState(''),
    [kind, setKind] = useState(''),
    [category, setCategory] = useState(''),
    [query, setQuery] = useState('');
  const [remove, setRemove] = useState<Entry | null>(null);
  const hidden = settings?.finance_private ?? true,
    s = useMemo(() => monthSummary(book, month), [book, month]);
  const startEntry = () => {
    if (book.accounts.some((a) => !a.archived)) setEditor({ kind: 'entry' });
    else {
      setTab('accounts');
      setEditor({ kind: 'account' });
    }
  };
  useEffect(() => {
    if (recordTarget?.page !== 'ledger') return;
    const [type, id] = recordTarget.id.split('/');
    if (type === 'new') startEntry();
    else if (type === 'account') {
      const row = book.accounts.find((a) => a.id === id);
      if (row) {
        setTab('accounts');
        setEditor({ kind: 'account', row });
      } else {
        showToast('找不到这条记录', 'info');
      }
    } else {
      const row = book.entries.find((t) => t.id === id);
      if (row) {
        setMonth(row.day.slice(0, 7));
        setTab('entries');
        setSource('');
        setCategory('');
        setKind('');
        setQuery('');
        setEditor({ kind: 'entry', row });
      } else {
        showToast('找不到这条记录', 'info');
      }
    }
    consumeRecordTarget(recordTarget);
  }, [recordTarget, book, consumeRecordTarget, showToast]);
  const accounts = useMemo(() => new Map(book.accounts.map(a => [a.id, a])), [book.accounts]);
  const rows = useMemo(() => {
    if (tab !== 'entries') return [];
    const term = query.trim().toLowerCase();
    return book.entries.filter(
    (t) =>
      t.day.startsWith(month) &&
      (!source || t.account_id === source || t.to_account_id === source) &&
      (!kind || kind === t.kind) &&
      (!category || category === t.category) &&
      (!term || [
        t.note,
        t.merchant,
        t.category,
        accounts.get(t.account_id)?.name,
        accounts.get(t.to_account_id ?? '')?.name,
      ]
        .join(' ')
        .toLowerCase()
        .includes(term))
    );
  }, [book.entries, accounts, tab, month, source, kind, category, query]);
  const options = useMemo(() => [
    ...new Set([...categories.expense, ...categories.income, ...book.categories.map((c) => c.name)]),
  ], [book.categories]);
  return (
    <div className="page-container ledger-page">
      <header className="page-heading">
        <h2>记账本</h2>
        <div className="header-actions">
          <PrivacyButton />
          <label>
            <input
              type="month"
              min="1000-01"
              max="9999-12"
              aria-label="账本月份"
              value={month}
              onChange={(e) => {
                if (e.target.value && e.target.validity.valid) setMonth(e.target.value);
              }}
            />
          </label>
          <button type="button" className="button primary" onClick={startEntry}>
            <Plus size={17} />
            记一笔
          </button>
        </div>
      </header>
      <section className="surface ledger-overview" aria-label="资产与月度概览">
        {(
          [
            ['净资产', s.net],
            ['总资产', s.assets],
            ['月收入', s.income],
            ['月支出', s.expense],
            ['月结余', s.balance],
          ] as const
        ).map(([label, n]) => (
          <div key={label}>
            <small>{label}</small>
            <strong key={String(hidden) + n} className="amount">
              {money(n, hidden)}
            </strong>
          </div>
        ))}
      </section>
      <div className="ledger-toolbar">
        <div className="tab-bar">
          {[
            ['entries', '流水明细'],
            ['accounts', '资金账户'],
            ['insights', '统计与预算'],
          ].map(([id, label]) => (
            <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'accounts' && (
          <button type="button" className="button small state-enter" onClick={() => setEditor({ kind: 'account' })}>
            <Plus size={16} />
            新建账户
          </button>
        )}
      </div>
      {tab === 'entries' && (
        <section className="surface ledger-panel state-enter">
          <div className="ledger-filters">
            <label className="input-with-icon">
              <Search size={15} />
              <input
                aria-label="搜索流水"
                placeholder="商户、备注或账户"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <Picker searchable aria-label="筛选账户" value={source} onValueChange={value => setSource(value)}>
              <option value="">全部账户</option>
              {book.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Picker>
            <Picker aria-label="筛选流水类型" value={kind} onValueChange={value => setKind(value)}>
              <option value="">全部类型</option>
              {Object.entries(entryLabels).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </Picker>
            <Picker searchable aria-label="筛选分类" value={category} onValueChange={value => setCategory(value)}>
              <option value="">全部分类</option>
              {options.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Picker>
          </div>
          {!rows.length && (
            <p className="panel-empty">
              {book.entries.length ? '这个月份或筛选条件下没有流水。' : '还没有账单，点击「记一笔」开始。'}
            </p>
          )}
          {rows.map((t, i) => (
            <React.Fragment key={t.id}>
              {rows[i - 1]?.day !== t.day && <h4 className="ledger-day">{t.day}</h4>}
              <div className="ledger-row">
                <button type="button" className="ledger-record" onClick={() => setEditor({ kind: 'entry', row: t })}>
                  <span className="entry-badge" data-kind={t.kind}>
                    {entryLabels[t.kind]}
                  </span>
                  <span>
                    <strong>{t.merchant || t.category || '账户转账'}</strong>
                    <small>
                      {[
                        accounts.get(t.account_id)?.name,
                        t.to_account_id ? '→ ' + accounts.get(t.to_account_id)?.name : '',
                        t.note,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  <b data-kind={t.kind}>
                    {hidden
                      ? '****'
                      : (t.kind === 'expense' ? '−' : t.kind === 'income' ? '+' : '') +
                        money(t.amount_cents, false)}
                  </b>
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={'删除账单 ' + (t.merchant || t.category || '转账')}
                  onClick={() => setRemove(t)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </React.Fragment>
          ))}
        </section>
      )}
      {tab === 'accounts' && (
        <div className="account-grid state-enter">
          {book.accounts.length === 0 && (
            <p className="surface ledger-panel">添加一个资金账户，记录期初余额。</p>
          )}
          {book.accounts.map((a) => {
            const Icon = icons[a.icon as keyof typeof icons] ?? Wallet;
            return (
              <button
                type="button"
                className="surface account-card"
                data-color={a.color}
                key={a.id}
                onClick={() => setEditor({ kind: 'account', row: a })}
              >
                <span className="account-header">
                  <i>
                    <Icon size={20} />
                  </i>
                  <span>
                    <strong>{a.name}</strong>
                    <small>
                      {accountKinds[a.kind]} {a.last_four && '· ' + a.last_four}
                    </small>
                  </span>
                  <Pencil size={14} />
                </span>
                <b className="account-balance">{money(a.balance_cents, hidden)}</b>
                <small>
                  {a.kind === 'credit'
                    ? '当前欠款 ' +
                      money(Math.max(0, -a.balance_cents), hidden) +
                      ' · 可用额度 ' +
                      money(a.limit_cents + a.balance_cents, hidden)
                    : a.included
                      ? '计入总资产'
                      : '独立统计'}
                  {a.archived ? ' · 已归档' : ''}
                </small>
                {a.note && <small>{a.note}</small>}
              </button>
            );
          })}
        </div>
      )}
      {tab === 'insights' && (
        <div className="state-enter">
          <Budget
            summary={s}
            month={month}
            today={today}
            hidden={hidden}
            edit={() => setEditor({ kind: 'budget' })}
          />
          <Insights key={month} book={book} month={month} hidden={hidden} />
        </div>
      )}
      {editor?.kind === 'entry' && <EntryEditor entry={editor.row} onClose={() => setEditor(null)} />}
      {editor?.kind === 'account' && <AccountEditor account={editor.row} onClose={() => setEditor(null)} />}
      {editor?.kind === 'budget' && (
        <BudgetEditor month={month} amount={s.budget} onClose={() => setEditor(null)} />
      )}
      <ConfirmModal
        isOpen={!!remove}
        title="删除这笔账单？"
        message="保存后会同步更新相关账户余额和月度统计。"
        confirmText="删除账单"
        isDanger
        onCancel={() => setRemove(null)}
        onConfirm={async () => {
          if (!remove) return;
          try {
            await window.electronAPI.ledger.deleteEntry(remove.id);
            await refreshBook();
            setRemove(null);
          } catch (e) {
            showToast(e instanceof Error ? e.message : '删除失败', 'error');
          }
        }}
      />
    </div>
  );
}
