import { Picker, SuggestInput } from '../components/common/Picker';
import { Checkbox } from '../components/common/Checkbox';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, FileText, Inbox, ListTodo, Pin, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Dialog } from '../components/common/Dialog';
import { Disclosure } from '../components/common/Disclosure';
import { useWorkbench } from '../contexts/WorkbenchContext';
import { Note } from '../types';

type View = 'active' | 'archived' | 'trash';
type Draft = Pick<Note, 'id' | 'title' | 'content' | 'category' | 'is_pinned'> & { tagText: string };
const categories = ['收件箱', '普通笔记', '灵感', '链接', '办事清单', '购物清单'];
const checkPattern = /^(\s*[-+*]\s+\[)([ xX])(\]\s*)(.*)$/;

export const NotesPage: React.FC = () => {
  const {
    notes, today, refreshNotes, refreshTasks, showToast, recordTarget, consumeRecordTarget, registerDraftSaver,
  } = useWorkbench();
  const [view, setView] = useState<View>('active');
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<'saved' | 'pending' | 'saving' | 'error'>('saved');
  const [working, setWorking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [conversion, setConversion] = useState<{ title: string; date: string } | null>(null);
  const currentDraft = useRef<Draft | null>(null);
  const revision = useRef(0);
  const persisted = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const saving = useRef<Promise<boolean> | null>(null);
  const busy = useRef(false);
  const selectionRequest = useRef(0);
  const contentInput = useRef<HTMLTextAreaElement>(null);

  const allCategories = useMemo(() => [...new Set([
    ...categories, ...notes.filter(note => !note.is_deleted).map(note => note.category).filter(Boolean),
  ])], [notes]);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return notes.filter(note => {
      if (view === 'trash' ? !note.is_deleted : note.is_deleted) return false;
      if (view !== 'trash' && Boolean(note.is_archived) !== (view === 'archived')) return false;
      if (view === 'active' && category && note.category !== category) return false;
      return !term || [note.title, note.content, ...note.tags].some(text => (text || '').toLocaleLowerCase().includes(term));
    });
  }, [notes, view, category, query]);

  const load = useCallback((note: Note | null) => {
    clearTimeout(timer.current);
    const next = note ? {
      id: note.id, title: note.title || '', content: note.content,
      category: note.category || '收件箱', tagText: note.tags.join('，'), is_pinned: note.is_pinned,
    } : null;
    currentDraft.current = next;
    revision.current = 0;
    persisted.current = 0;
    setDraft(next);
    setStatus('saved');
  }, []);

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    if (saving.current) return saving.current;
    if (persisted.current === revision.current) return true;

    const work = async () => {
      while (persisted.current < revision.current) {
        const note = currentDraft.current;
        if (!note) break;
        const version = revision.current;
        setStatus('saving');
        try {
          await window.electronAPI.notes.save({
            id: note.id, title: note.title.trim(), content: note.content,
            category: note.category.trim() || '收件箱',
            tags: note.tagText.split(/[,，\s]+/).map(tag => tag.trim()).filter(Boolean),
            is_pinned: note.is_pinned,
            note_type: note.content.split('\n').some(line => checkPattern.test(line)) ? 'checklist' : 'text',
          });
        } catch (error) {
          setStatus('error');
          showToast(`笔记未保存：${error instanceof Error ? error.message : String(error)}`, 'error');
          return false;
        }
        persisted.current = version;
        await refreshNotes();
      }
      setStatus('saved');
      return true;
    };
    saving.current = work();
    try {
      return await saving.current;
    } finally {
      saving.current = null;
    }
  }, [refreshNotes, showToast]);

  useEffect(() => registerDraftSaver(flush), [flush, registerDraftSaver]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const edit = (changes: Partial<Draft>) => {
    if (!currentDraft.current || busy.current) return;
    const next = { ...currentDraft.current, ...changes };
    currentDraft.current = next;
    revision.current++;
    setDraft(next);
    setStatus('pending');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 600);
  };

  const select = async (note: Note) => {
    const sequence = ++selectionRequest.current;
    if (currentDraft.current?.id === note.id) return;
    if (!busy.current && await flush() && sequence === selectionRequest.current) load(note);
  };

  const switchView = async (next: View, nextCategory = '') => {
    const sequence = ++selectionRequest.current;
    if (busy.current || !await flush() || sequence !== selectionRequest.current) return;
    setView(next);
    setCategory(nextCategory);
    setQuery('');
    load(null);
  };

  useEffect(() => {
    if (recordTarget?.page !== 'notes') return;
    const hit = notes.find(note => note.id === recordTarget.id && !note.is_deleted);
    if (hit) {
      setView(hit.is_archived ? 'archived' : 'active');
      setCategory('');
      setQuery('');
      load(hit);
    } else {
      showToast('找不到这条笔记', 'info');
    }
    consumeRecordTarget(recordTarget);
  }, [recordTarget, notes, consumeRecordTarget, load, showToast]);

  const action = async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    try {
      if (await flush()) await work();
    } catch (error) {
      showToast(`操作未完成：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };

  const create = () => action(async () => {
    const chosenCategory = view === 'active' && category ? category : '收件箱';
    const { id } = await window.electronAPI.notes.save({ title: '', content: '', category: chosenCategory });
    setView('active');
    setCategory(view === 'active' ? category : '');
    setQuery('');
    load({ id, title: '', content: '', category: chosenCategory, tags: [], is_pinned: 0,
      is_archived: 0, is_deleted: 0, note_type: 'text', created_at: '', updated_at: '' });
    await refreshNotes();
    requestAnimationFrame(() => document.getElementById('note-title')?.focus());
  });

  const archive = () => action(async () => {
    const active = currentDraft.current;
    if (!active) return;
    await window.electronAPI.notes.save({ id: active.id, is_archived: view === 'archived' ? 0 : 1 });
    load(null);
    await refreshNotes();
    showToast(view === 'archived' ? '已取消归档' : '已归档');
  });

  const remove = () => action(async () => {
    const active = currentDraft.current;
    if (!active) return;
    await window.electronAPI.notes.delete(active.id);
    setConfirmDelete(false);
    load(null);
    await refreshNotes();
    showToast('笔记已移入回收站');
  });

  const restore = (note: Note) => action(async () => {
    await window.electronAPI.notes.save({ id: note.id, is_deleted: 0 });
    if (currentDraft.current?.id === note.id) load(null);
    await refreshNotes();
    showToast('已恢复笔记');
  });

  const convert = () => action(async () => {
    if (!conversion?.title.trim() || !currentDraft.current) return;
    const note = currentDraft.current;
    await window.electronAPI.tasks.create({
      title: conversion.title.trim(), description: note.content, source_note_id: note.id,
      plan_date: conversion.date || null, category: '工作', tags: ['来自随手记'],
    });
    setConversion(null);
    await refreshTasks();
    showToast('已从笔记创建任务');
  });

  const lines = draft?.content.split('\n') ?? [];
  const checklist = lines.flatMap((line, index) => {
    const match = checkPattern.exec(line);
    return match ? [{ index, match }] : [];
  });

  return (
    <div className="page-container notes-page">
      <header className="page-heading">
        <h2>随手记</h2>
        <button type="button" className="button primary" onClick={create} disabled={working}><Plus size={17} />新建笔记</button>
      </header>
      <div className="notes-board">
        <section className="surface notes-list" aria-label="笔记列表">
          <div className="notes-filters">
            <div className="tab-bar" aria-label="笔记范围">
              <button type="button" aria-pressed={view === 'active'} disabled={working} onClick={() => void switchView('active')}><Inbox size={14} />笔记</button>
              <button type="button" aria-pressed={view === 'archived'} disabled={working} onClick={() => void switchView('archived')}><Archive size={14} />归档</button>
              <button type="button" aria-pressed={view === 'trash'} disabled={working} onClick={() => void switchView('trash')}><Trash2 size={14} />回收站</button>
            </div>
            <div>
              <label className="input-with-icon"><Search size={15} />
                <input aria-label="筛选笔记" placeholder="筛选笔记" value={query} onChange={event => setQuery(event.target.value)} />
              </label>
              <Disclosure open={view === 'active'}>
                <div className="grid pt-2">
                  <Picker key={view === 'active' ? 'active' : 'inactive'} searchable aria-label="笔记分类"
                    value={category} disabled={working || view !== 'active'} onValueChange={value => void switchView('active', value)}>
                    <option value="">全部</option>
                    {allCategories.map(item => <option key={item}>{item}</option>)}
                  </Picker>
                </div>
              </Disclosure>
            </div>
          </div>
          <div className="note-rows">
            {filtered.length === 0 && <p className="panel-empty">{query ? '未找到匹配笔记' : '这里还没有笔记'}</p>}
            {filtered.map(note => (
              <div className="note-row" key={note.id}>
                <button type="button" className="note-entry" aria-pressed={draft?.id === note.id}
                  onClick={() => void select(note)} disabled={working}>
                  <span>{note.is_pinned ? <Pin size={14} /> : <FileText size={14} />}{note.title || '无标题笔记'}</span>
                  <small>{note.content || note.category}</small>
                </button>
                {view === 'trash' && (
                  <button type="button" className="icon-button" title="恢复笔记" aria-label={`恢复 ${note.title || '无标题笔记'}`}
                    disabled={working} onClick={() => void restore(note)}><RotateCcw size={16} /></button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="surface note-editor" aria-label="笔记编辑器">
          {draft && view !== 'trash' ? (
            <>
              <div className="note-toolbar">
                <span role="status" className={status === 'error' ? 'text-danger-ink' : 'muted'}>
                  {{ saved: '已保存', saving: '正在保存…', pending: '等待保存…', error: '保存失败' }[status]}
                </span>
                {status === 'error' && <button type="button" className="button small" onClick={() => void flush()}>重试保存</button>}
                <button type="button" className="icon-button" title={draft.is_pinned ? '取消置顶' : '置顶'}
                  aria-label={draft.is_pinned ? '取消置顶' : '置顶'} aria-pressed={Boolean(draft.is_pinned)}
                  disabled={working} onClick={() => edit({ is_pinned: draft.is_pinned ? 0 : 1 })}><Pin size={16} /></button>
                <button type="button" className="icon-button" title={view === 'archived' ? '取消归档' : '归档笔记'}
                  aria-label={view === 'archived' ? '取消归档' : '归档笔记'} disabled={working}
                  onClick={() => void archive()}><Archive size={16} /></button>
                <button type="button" className="icon-button" title="删除笔记" aria-label="删除笔记"
                  disabled={working} onClick={() => setConfirmDelete(true)}><Trash2 size={16} /></button>
              </div>
              <div className="note-fields">
                <input id="note-title" className="note-title" aria-label="笔记标题" placeholder="无标题笔记"
                  value={draft.title} disabled={working} onChange={event => edit({ title: event.target.value })} />
                <div className="note-details">
                  <label>分类<SuggestInput label="笔记分类名称" items={allCategories} value={draft.category} disabled={working}
                    onValueChange={category => edit({category})}/></label>
                  <label>标签<input placeholder="用逗号分隔" value={draft.tagText} disabled={working}
                    onChange={event => edit({ tagText: event.target.value })} /></label>
                </div>
                <textarea ref={contentInput} aria-label="笔记内容" placeholder="写下想法、链接或待办事项…"
                  value={draft.content} disabled={working} onChange={event => edit({ content: event.target.value })} />
                {checklist.length > 0 && (
                  <ul className="note-checklist" aria-label="清单">
                    {checklist.map(({ index, match }) => (
                      <li key={index}>
                        <label>
                          <Checkbox checked={match[2] !== ' '} disabled={working}
                            onChange={event => {
                              const updated = [...lines];
                              updated[index] = match[1] + (event.target.checked ? 'x' : ' ') + match[3] + match[4];
                              edit({ content: updated.join('\n') });
                            }} />{match[4] || '清单项'}
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="button small" disabled={working} onClick={() => {
                    edit({ content: (draft.content ? draft.content + '\n' : '') + '- [ ] ' });
                    requestAnimationFrame(() => {
                      const editor = contentInput.current;
                      editor?.focus();
                      editor?.setSelectionRange(editor.value.length, editor.value.length);
                    });
                  }}><ListTodo size={16} />插入清单项</button>
                  <button type="button" className="button small" disabled={working}
                    onClick={() => setConversion({ title: draft.title.trim() || draft.content.trim().match(/^.{1,30}/u)?.[0] || '新建任务', date: today })}>
                    转为任务
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="note-placeholder">
              <FileText size={27} strokeWidth={1.5} />
              <p>{draft ? draft.content || '这条笔记没有正文' : '选择一条笔记开始'}</p>
            </div>
          )}
        </section>
      </div>
      <ConfirmModal isOpen={confirmDelete} title="移入回收站" message="可以从随手记的回收站恢复这条笔记。"
        confirmText="移入回收站" isDanger onConfirm={remove} onCancel={() => setConfirmDelete(false)} />
      {conversion && (
        <Dialog title="转为任务" className="p-6" onClose={() => { if (!working) setConversion(null); }}>
          <form className="space-y-4"
            onSubmit={event => { event.preventDefault(); void convert(); }}>
            <h3>转为任务</h3>
            <label className="form-field">任务标题<input data-initial-focus required value={conversion.title}
              onChange={event => setConversion({ ...conversion, title: event.target.value })} /></label>
            <label className="form-field">计划日期<input type="date" value={conversion.date}
              onChange={event => setConversion({ ...conversion, date: event.target.value })} /></label>
            <div className="modal-actions">
              <button type="button" className="button" disabled={working} onClick={() => setConversion(null)}>取消</button>
              <button type="submit" className="button primary" disabled={working || !conversion.title.trim()}>创建任务</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
};
