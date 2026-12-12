import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Bot, CalendarHeart, ClipboardList, NotebookPen, Search, Wallet, Receipt, X } from 'lucide-react';
import { GlobalSearchResult } from '../../types';
import { useWorkbench } from '../../contexts/WorkbenchContext';
import { Dialog } from '../common/Dialog';

const resultTypes = {
  account: { label: '账户', icon: Wallet },
  transaction: { label: '账单', icon: Receipt },
  task: { label: '任务', icon: ClipboardList },
  note: { label: '笔记', icon: NotebookPen },
  family: { label: '纪念日', icon: CalendarHeart },
  ai: { label: 'AI 服务商', icon: Bot },
} as const;
type SearchFilter = keyof typeof resultTypes | 'all';

export function GlobalSearchModal() {
  const { searchOpen, searchText, closeSearch, openRecord } = useWorkbench();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GlobalSearchResult[]>([]);
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!searchOpen) return;
    setQuery(searchText);
    setResults([]);
    setSelected(0);
    setFilter('all');
  }, [searchOpen, searchText]);

  useEffect(() => {
    if (!searchOpen) return;
    let active = true;
    const term = query.trim();
    setResults([]);
    setError('');
    setSelected(0);
    setLoading(Boolean(term));
    if (!term) return;

    const timer = setTimeout(async () => {
      try {
        const matches = await window.electronAPI.search.global(term);
        if (active) setResults(matches);
      } catch {
        if (active) setError('搜索暂时不可用');
      } finally {
        if (active) setLoading(false);
      }
    }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [searchOpen, query, retry]);

  if (!searchOpen) return null;

  const matches = filter === 'all' ? results : results.filter(item => item.type === filter);
  const go = async (item: GlobalSearchResult) => {
    if (await openRecord(item.targetPage, item.id)) closeSearch();
  };

  return (
    <Dialog title="搜索工作台" onClose={closeSearch} className="search-dialog">
      <div className="palette-input">
        <Search size={22} />
        <input ref={input} data-initial-focus aria-label="搜索本地记录" value={query}
          role="combobox" aria-autocomplete="list" aria-expanded={matches.length > 0}
          aria-controls="search-matches" aria-activedescendant={matches[selected] ? `match-${selected}` : undefined}
          autoComplete="off" placeholder="搜索任务、笔记、纪念日、服务商或账本…"
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || matches.length === 0) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              const item = matches[selected];
              if (item) void go(item);
            } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              const direction = event.key === 'ArrowUp' ? -1 : 1;
              const next = (selected + direction + matches.length) % matches.length;
              setSelected(next);
              document.getElementById(`match-${next}`)?.scrollIntoView({ block: 'nearest' });
            }
          }} />
        <button type="button" className="icon-button" aria-label="关闭搜索" onClick={closeSearch}><X size={18} /></button>
      </div>
      <div className="palette-filters tab-bar">
        {(['all', ...Object.keys(resultTypes)] as SearchFilter[]).map(key => (
          <button type="button" key={key} aria-pressed={filter === key}
            onClick={() => {
              setFilter(key);
              setSelected(0);
              input.current?.focus();
              document.getElementById('search-matches')?.scrollTo(0, 0);
            }}>{key === 'all' ? '全部' : resultTypes[key].label}</button>
        ))}
      </div>
      <div className="palette-results" id="search-matches" role="listbox" aria-label="搜索结果" hidden={!matches.length}>
        {matches.map((item, index) => {
          const Icon = resultTypes[item.type].icon;
          return (
            <button key={`${item.type}-${item.id}`} id={`match-${index}`} type="button" className="search-result"
              role="option" tabIndex={-1} aria-selected={index === selected}
              onMouseMove={index === selected ? undefined : () => setSelected(index)} onClick={() => void go(item)}>
              <span className="result-icon"><Icon size={18} /></span>
              <span className="result-text"><strong>{item.title}</strong><small>{item.subtitle}</small></span>
              <ArrowUpRight size={16} />
            </button>
          );
        })}
      </div>
      {!matches.length && <div className="palette-results">
        {error
          ? <div className="panel-empty" role="alert">{error} <button type="button" className="button small" onClick={() => setRetry(value => value + 1)}>重试</button></div>
          : <p className="panel-empty" role="status">{loading ? '正在搜索…' : query.trim() ? '未找到匹配记录' : '输入关键词开始搜索'}</p>}
      </div>}
    </Dialog>
  );
}
