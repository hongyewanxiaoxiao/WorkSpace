import React, { useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, ArrowUpRight, Wallet, Plus } from 'lucide-react';
import { money, monthSummary, type Book } from '../../core/finance';
import { useWorkbench } from '../contexts/WorkbenchContext';

export function PrivacyButton() {
  const { settings, refreshSettings, showToast } = useWorkbench();
  const hidden = settings?.finance_private ?? true;
  const busy = useRef(false);
  return (
    <button
      className="icon-button"
      type="button"
      aria-pressed={hidden}
      disabled={!settings}
      aria-label={hidden ? '显示金额' : '隐藏金额'}
      onClick={async () => {
        if (busy.current) return;
        busy.current = true;
        try {
          await window.electronAPI.settings.update({ finance_private: !hidden });
          await refreshSettings();
        } catch (e) {
          showToast(e instanceof Error ? e.message : '金额隐私设置保存失败', 'error');
        } finally {
          busy.current = false;
        }
      }}
    >
      {hidden ? <EyeOff size={17} /> : <Eye size={17} />}
    </button>
  );
}
export function DashboardLedger() {
  const { book, today, settings, setCurrentTab, openRecord } = useWorkbench(),
    s = useMemo(() => monthSummary(book, today.slice(0, 7)), [book, today]),
    hidden = settings?.finance_private ?? true;
  return (
    <section className="surface dashboard-ledger">
      <div className="section-heading">
        <span className="section-icon">
          <Wallet size={18} />
        </span>
        <h3>本月账本</h3>
        <PrivacyButton />
        <button type="button" className="icon-button" aria-label="打开记账本" onClick={() => void setCurrentTab('ledger')}>
          <ArrowUpRight size={18} />
        </button>
      </div>
      <div className="ledger-pair">
        <div>
          <small>本月支出</small>
          <strong>{money(s.expense, hidden)}</strong>
        </div>
        <div>
          <small>本月收入</small>
          <strong>{money(s.income, hidden)}</strong>
        </div>
      </div>
      <button type="button" className="button small" onClick={() => void openRecord('ledger', 'new')}>
        <Plus size={15} />
        记一笔
      </button>
    </section>
  );
}
const tones = ['#19847c', '#5586c4', '#a281b6', '#cb8859', '#928644', '#4e93a1', '#ac6576', '#75869b'];
export function Budget({
  summary: s,
  month,
  today,
  hidden,
  edit,
}: {
  summary: ReturnType<typeof monthSummary>;
  month: string;
  today: string;
  hidden: boolean;
  edit: () => void;
}) {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate(),
    period = today.slice(0, 7);
  const left = month < period ? 0 : month === period ? days - Number(today.slice(8)) + 1 : days;
  const ratio = s.budget ? s.expense / s.budget : 0;
  return (
    <section className="surface ledger-panel">
      <header className="section-heading">
        <h3>月度预算</h3>
        <button type="button" className="text-action" onClick={edit}>
          {s.budget ? '调整预算' : '设置预算'}
        </button>
      </header>
      {s.budget ? (
        <>
          <p className="budget-line">
            <strong>{money(s.expense, hidden)}</strong>
            <span> / {money(s.budget, hidden)}</span>
          </p>
          <div className="meter" data-state={ratio >= 1 ? 'over' : ratio >= 0.8 ? 'near' : 'ok'}>
            <i style={{ transform: 'scaleX(' + Math.min(ratio, 1) + ')' }} />
          </div>
          <p className="muted">
            {ratio > 1 ? '已超出预算' : ratio === 1 ? '预算已用完' : ratio >= 0.8 ? '预算已接近上限' : '预算使用中'} ·{' '}
            {hidden ? '****' : Math.round(ratio * 100) + '%'}
            {left > 0
              ? ' · 剩余日均 ' + money(Math.floor(Math.max(s.budget - s.expense, 0) / left), hidden)
              : ' · 月份已结束'}
          </p>
        </>
      ) : (
        <p className="row-empty">设定本月可用金额，跟踪每天的支出。</p>
      )}
    </section>
  );
}
function monthBack(month: string, n: number) {
  const [y, m] = month.split('-').map(Number),
    d = new Date(y, m - 1 - n, 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
export function Insights({ book, month, hidden }: { book: Book; month: string; hidden: boolean }) {
  const [hint, setHint] = useState<{ label: string; value: number; category: boolean } | null>(null);
  const { ranked, total, months, peak } = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, i) => ({ key: monthBack(month, 5 - i), income: 0, expense: 0 }));
    const periods = new Map(months.map(item => [item.key, item]));
    const byCat = new Map<string, number>();
    for (const row of book.entries) {
      if (row.kind === 'transfer') continue;
      const period = periods.get(row.day.slice(0, 7));
      if (!period) continue;
      period[row.kind] += row.amount_cents;
      if (period.key === month && row.kind === 'expense') byCat.set(row.category, (byCat.get(row.category) ?? 0) + row.amount_cents);
    }
    return { months, ranked: [...byCat].sort((a, b) => b[1] - a[1]), total: months[5].expense,
      peak: Math.max(1, ...months.flatMap(v => [v.income, v.expense])) };
  }, [book.entries, month]);
  const assets = useMemo(() => book.accounts.filter(a => a.included)
    .sort((a, b) => Math.abs(b.balance_cents) - Math.abs(a.balance_cents)), [book.accounts]);
  const maximum = Math.max(1, Math.abs(assets[0]?.balance_cents ?? 0));
  const events = (label: string, value: number, category = false) => ({
    onMouseEnter: () => setHint({ label, value, category }),
    onMouseLeave: () => setHint(null),
    onFocus: () => setHint({ label, value, category }),
    onBlur: () => setHint(null),
  });
  let offset = 0;
  return (
    <div className="insights-grid">
      <section className="surface ledger-panel">
        <h3>分类支出</h3>
        {!total ? (
          <p className="row-empty">本月还没有支出。</p>
        ) : (
          <div className="chart-split">
            <svg className="category-ring" viewBox="0 0 120 120" role="img" aria-label="分类支出占比">
              {ranked.map(([name, n], i) => {
                const portion = (n / total) * 100,
                  start = offset;
                offset += portion;
                return (
                  <circle
                    key={name}
                    cx="60"
                    cy="60"
                    r="44"
                    fill="none"
                    stroke={tones[i % tones.length]}
                    strokeWidth={hint?.category && hint.label === name ? '15.5' : '13'}
                    opacity={hint?.category && hint.label !== name ? 0.45 : 1}
                    pathLength="100"
                    transform="rotate(-90 60 60)"
                    strokeDasharray={portion + ' ' + (100 - portion)}
                    strokeDashoffset={-start}
                    {...events(name, n, true)}
                  />
                );
              })}
              <text x="60" y="60" textAnchor="middle" dominantBaseline="central">
                {ranked.length} 类
              </text>
            </svg>
            <div className="chart-key">
              {ranked.map(([name, n], i) => (
                <div key={name} tabIndex={0} {...events(name, n, true)}>
                  <i style={{ background: tones[i % tones.length] }} />
                  <span>{name}</span>
                  <b>{hidden ? '****' : Math.round((n / total) * 100) + '%'}</b>
                  <small>{money(n, hidden)}</small>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
      <section className="surface ledger-panel">
        <h3>近半年收支</h3>
        <div className="trend-legend">
          <i />
          收入 <i />
          支出
        </div>
        <div className="trend">
          {months.map((v) => (
            <div className="trend-month" key={v.key}>
              <div className="trend-bars">
                {(['income', 'expense'] as const).map((k) => (
                  <div
                    key={k}
                    tabIndex={0}
                    aria-label={v.key + (k === 'income' ? '收入' : '支出') + money(v[k], hidden)}
                    {...events(v.key + (k === 'income' ? ' 收入' : ' 支出'), v[k])}
                  >
                    <i data-kind={k} style={{ transform: 'scaleY(' + v[k] / peak + ')' }} />
                  </div>
                ))}
              </div>
              <small>{Number(v.key.slice(5))}月</small>
            </div>
          ))}
        </div>
      </section>
      <section className="surface ledger-panel">
        <h3>账户资产分布</h3>
        {!assets.length && <p className="row-empty">暂无计入资产的账户。</p>}
        <div className="distribution">
          {assets.map((a) => (
            <div key={a.id} tabIndex={0} {...events(a.name, a.balance_cents)}>
              <span>{a.name}</span>
              <b>{money(a.balance_cents, hidden)}</b>
              <div className="meter" data-color={a.color}>
                <i style={{ transform: 'scaleX(' + Math.abs(a.balance_cents) / maximum + ')' }} />
              </div>
            </div>
          ))}
        </div>
      </section>
      {hint && (
        <div className="chart-tip" role="tooltip">
          {hint.label} <strong>{money(hint.value, hidden)}</strong>
        </div>
      )}
    </div>
  );
}
