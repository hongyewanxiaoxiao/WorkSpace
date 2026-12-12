import { Picker, SuggestInput } from '../components/common/Picker';
import { Checkbox } from '../components/common/Checkbox';
import React, { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Dialog } from '../components/common/Dialog';
import { Disclosure } from '../components/common/Disclosure';
import { useWorkbench } from '../contexts/WorkbenchContext';
import {
  accountColors,
  accountIcons,
  accountKinds,
  categories,
  entryLabels,
  parseCents,
  type Account,
  type AccountKind,
  type Entry,
  type EntryKind,
} from '../../core/finance';

export const iconLabels = ['钱包', '银行', '卡片', '钞票', '硬币'];
export const colorLabels = ['翡翠', '湛蓝', '鸢尾', '玫瑰', '琥珀', '石墨'];
export const templates: [string, AccountKind, string, string][] = [
  ['微信零钱', 'wechat', 'wallet', 'jade'],
  ['微信零钱通', 'wechat', 'coin', 'jade'],
  ['支付宝余额', 'alipay', 'wallet', 'blue'],
  ['余额宝', 'alipay', 'coin', 'blue'],
  ['花呗', 'credit', 'card', 'blue'],
  ...['工商银行', '建设银行', '招商银行', '农业银行', '中国银行', '交通银行', '邮储银行'].map(
    (bank, i) =>
      [bank + '储蓄卡', 'debit', 'bank', accountColors[i % accountColors.length]] as [
        string,
        AccountKind,
        string,
        string,
      ]
  ),
  ['信用卡', 'credit', 'card', 'violet'],
  ['现金', 'cash', 'cash', 'amber'],
  ['自定义账户', 'other', 'wallet', 'slate'],
];
function Editor({
  title,
  onClose,
  save,
  children,
}: {
  title: string;
  onClose: () => void;
  save: (data: FormData) => Promise<void>;
  children: React.ReactNode;
}) {
  const { refreshBook } = useWorkbench();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const working = useRef(false),
    close = () => {
      if (!working.current) onClose();
    };
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      await save(data);
      await refreshBook();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败，请重试');
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} onClose={close} className="ledger-dialog">
      <form onSubmit={submit}>
        <header className="section-heading">
          <h3>{title}</h3>
          <button className="icon-button" type="button" aria-label="关闭" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <fieldset disabled={busy} className="ledger-fields">
          {children}
        </fieldset>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <footer className="modal-actions">
          <button className="button" type="button" onClick={close} disabled={busy}>
            取消
          </button>
          <button className="button primary" type="submit" disabled={busy}>
            {busy ? '保存中…' : '保存'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
function val(data: FormData, key: string) {
  return String(data.get(key) ?? '');
}
function Amount({
  label,
  name,
  cents,
  required = true,
  disabled,
}: {
  label: string;
  name: string;
  cents?: number;
  required?: boolean;
  disabled?: boolean;
}) {
  const { settings } = useWorkbench();
  return (
    <label className="form-field">
      {label}
      <input
        name={name}
        type={settings?.finance_private === false ? 'text' : 'password'}
        inputMode="decimal"
        placeholder="0.00"
        autoComplete="off"
        required={required}
        disabled={disabled}
        defaultValue={cents === undefined ? '' : (cents / 100).toFixed(2)}
      />
    </label>
  );
}
export function AccountEditor({ account, onClose }: { account?: Account; onClose: () => void }) {
  const [name, setName] = useState(account?.name ?? ''),
    [kind, setKind] = useState<AccountKind>(account?.kind ?? 'cash');
  const [icon, setIcon] = useState(account?.icon ?? 'cash'),
    [color, setColor] = useState(account?.color ?? 'jade');
  const credit = kind === 'credit';
  return (
    <Editor
      title={account ? '编辑账户' : '新建账户'}
      onClose={onClose}
      save={async (data) => {
        const opening = parseCents(val(data, 'opening') || '0');
        await window.electronAPI.ledger.saveAccount(account?.id ?? null, {
          name,
          kind,
          icon,
          color,
          opening_cents: credit ? -opening : opening,
          limit_cents: credit ? parseCents(val(data, 'limit') || '0') : 0,
          included: Number(data.has('included')),
          archived: Number(data.has('archived')),
          last_four: val(data, 'four'),
          note: val(data, 'note'),
        });
      }}
    >
      {!account && (
        <label className="form-field wide">
          快捷模板
          <Picker searchable aria-label="快捷模板"
            name="template"
            defaultValue=""
            onValueChange={value => {
              const t = templates[Number(value)];
              if (t) {
                setName(t[0]);
                setKind(t[1]);
                setIcon(t[2]);
                setColor(t[3]);
              }
            }}
          >
            <option value="" disabled>
              选择微信、支付宝、银行或现金
            </option>
            {templates.map(([n], i) => (
              <option key={n} value={i}>
                {n}
              </option>
            ))}
          </Picker>
        </label>
      )}
      <label className="form-field">
        账户名称
        <input
          data-initial-focus
          name="accountName"
          autoComplete="off"
          required
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="form-field">
        账户类型
        <Picker aria-label="账户类型" name="kind" value={kind} onValueChange={value => setKind(value as AccountKind)}>
          {Object.entries(accountKinds).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </Picker>
      </label>
      <div className="ledger-fields wide items-start">
        <div>
          <Amount
            key={account && credit ? 'debt' : 'asset'}
            name="opening"
            label={credit ? '期初欠款（溢缴填负数）' : '期初余额'}
            cents={(account?.opening_cents ?? 0) * (credit ? -1 : 1)}
          />
          <Disclosure open={credit}>
            <div className="pt-3">
              <Amount name="limit" label="信用额度" cents={account?.limit_cents ?? 0} disabled={!credit} />
            </div>
          </Disclosure>
        </div>
        <label className="form-field">
          卡号后四位
          <input
            inputMode="numeric"
            name="four"
            pattern="[0-9]{4}"
            maxLength={4}
            defaultValue={account?.last_four}
          />
        </label>
      </div>
      <label className="form-field">
        图标
        <Picker aria-label="图标" value={icon} onValueChange={value => setIcon(value)}>
          {accountIcons.map((v, i) => (
            <option key={v} value={v}>
              {iconLabels[i]}
            </option>
          ))}
        </Picker>
      </label>
      <label className="form-field">
        主题色
        <Picker aria-label="主题色" value={color} onValueChange={value => setColor(value)}>
          {accountColors.map((v, i) => (
            <option key={v} value={v}>
              {colorLabels[i]}
            </option>
          ))}
        </Picker>
      </label>
      <label className="form-field wide">
        账户备注
        <input name="note" maxLength={1000} defaultValue={account?.note} />
      </label>
      <label>
        <Checkbox name="included" defaultChecked={account ? !!account.included : true} />{' '}
        计入总资产
      </label>
      {account && (
        <label>
          <Checkbox name="archived" defaultChecked={!!account.archived} /> 归档账户
        </label>
      )}
    </Editor>
  );
}
export function EntryEditor({ entry, onClose }: { entry?: Entry; onClose: () => void }) {
  const { book, today } = useWorkbench();
  const [kind, setKind] = useState<EntryKind>(entry?.kind ?? 'expense');
  const eligible = book.accounts.filter(
    (a) => !a.archived || a.id === entry?.account_id || a.id === entry?.to_account_id
  );
  const [account, setAccount] = useState(entry?.account_id ?? eligible[0]?.id ?? '');
  const destinations = eligible.filter(
    (a) => a.id !== account && (!a.archived || a.id === entry?.to_account_id)
  );
  const [dest, setDest] = useState(entry?.to_account_id ?? '');
  const choices =
    kind === 'transfer'
      ? []
      : [
          ...new Set([
            ...categories[kind],
            ...book.categories.filter((c) => c.kind === kind).map((c) => c.name),
          ]),
        ];
  return (
    <Editor
      title={entry ? '编辑账单' : '记一笔'}
      onClose={onClose}
      save={async (data) => {
        await window.electronAPI.ledger.saveEntry(entry?.id ?? null, {
          kind,
          account_id: account,
          to_account_id: kind === 'transfer' ? val(data, 'destination') : null,
          amount_cents: parseCents(val(data, 'amount')),
          day: val(data, 'day'),
          category: val(data, 'category'),
          note: val(data, 'note'),
          merchant: val(data, 'merchant'),
        });
      }}
    >
      <div className="tab-bar wide">
        {(Object.keys(entryLabels) as EntryKind[]).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
            {entryLabels[k]}
          </button>
        ))}
      </div>
      <Amount name="amount" label="金额（元）" cents={entry?.amount_cents} />
      <label className="form-field">
        日期
        <input name="day" type="date" required min="1000-01-01" max="9999-12-31" defaultValue={entry?.day ?? today} />
      </label>
      <label className="form-field">
        {kind === 'transfer' ? '转出账户' : '资金账户'}
        <Picker searchable aria-label="资金账户" name="account" value={account} required onValueChange={value => setAccount(value)}>
          {eligible
            .filter((a) => !a.archived || a.id === entry?.account_id)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </Picker>
      </label>
      {kind === 'transfer' ? (
        <label key={kind} className="form-field state-enter">
          转入账户
          <Picker searchable aria-label="转入账户"
            name="destination"
            required
            value={destinations.some((a) => a.id === dest) ? dest : (destinations[0]?.id ?? '')}
            onValueChange={value => setDest(value)}
          >
            {!destinations.length && <option value="">请先添加另一账户</option>}
            {destinations.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Picker>
        </label>
      ) : (
        <label key={kind} className="form-field state-enter">
          分类
          <SuggestInput name="category" label="流水分类" items={choices} required maxLength={40}
            defaultValue={kind === entry?.kind ? entry.category : choices[0]} placeholder="选择或输入新分类" />
        </label>
      )}
      <label className="form-field wide">
        商户或交易对象
        <input name="merchant" maxLength={100} defaultValue={entry?.merchant} />
      </label>
      <label className="form-field wide">
        账单备注
        <input name="note" maxLength={1000} defaultValue={entry?.note} />
      </label>
    </Editor>
  );
}
export function BudgetEditor({
  month,
  amount,
  onClose,
}: {
  month: string;
  amount: number;
  onClose: () => void;
}) {
  return (
    <Editor
      title={month + ' 月度预算'}
      onClose={onClose}
      save={async (data) => {
        await window.electronAPI.ledger.setBudget(month, parseCents(val(data, 'budget') || '0'));
      }}
    >
      <Amount label="总预算（0 表示取消）" name="budget" cents={amount} />
    </Editor>
  );
}
