import React, { useRef, useState } from 'react';
import { ClipboardList, NotebookPen } from 'lucide-react';
import { useWorkbench } from '../../contexts/WorkbenchContext';
import { Dialog } from '../common/Dialog';
import { formatDateYMD } from '../../lib/lunar';

export function QuickCaptureModal() {
  const { quickCaptureOpen, setQuickCaptureOpen, openRecord, refreshNotes, refreshTasks, showToast } = useWorkbench();
  const [type, setType] = useState<'note' | 'task'>('note');
  const [content, setContent] = useState('');
  const [pending, setPending] = useState(false);
  const saving = useRef(false);
  if (!quickCaptureOpen) return null;

  const close = () => {
    if (!saving.current) {
      setQuickCaptureOpen(false);
      setContent('');
    }
  };

  const save = async () => {
    const value = content.trim();
    if (!value || saving.current) return;
    saving.current = true;
    setPending(true);
    try {
      if (type === 'note') {
        const title = value.split('\n')[0];
        await window.electronAPI.notes.save({ title: title.length > 25 ? title.slice(0, 25) + '…' : title,
          content: value, category: '收件箱', tags: ['快速记录'] });
        await refreshNotes();
        showToast('已存入随手记');
      } else {
        await window.electronAPI.tasks.create({ title: value, category: '工作', plan_date: formatDateYMD(new Date()), tags: ['快速创建'] });
        await refreshTasks();
        showToast('已添加今日任务');
      }
      setContent('');
      setQuickCaptureOpen(false);
    } catch (error) {
      showToast(`保存失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      saving.current = false;
      setPending(false);
    }
  };

  return (
    <Dialog title="快速记录" onClose={close} className="capture-dialog p-6">
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
        <h3>快速记录</h3>
        <div className="tab-bar">
          <button type="button" aria-pressed={type === 'note'} onClick={() => setType('note')} disabled={pending}><NotebookPen size={16} />随手记</button>
          <button type="button" aria-pressed={type === 'task'} onClick={() => setType('task')} disabled={pending}><ClipboardList size={16} />今日任务</button>
          <button type="button" disabled={pending} onClick={async () => {
            if (saving.current) return;
            saving.current = true;
            setPending(true);
            try {
              if (await openRecord('ledger', 'new')) {
                setContent('');
                setQuickCaptureOpen(false);
              }
            } finally {
              saving.current = false;
              setPending(false);
            }
          }}>记一笔</button>
        </div>
        <textarea data-initial-focus rows={5} aria-label="记录内容" value={content} disabled={pending}
          onChange={event => setContent(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void save();
            }
          }} placeholder={type === 'note' ? '写下想法或备忘…' : '今天要做什么？'} />
        <div className="modal-actions">
          <button type="button" className="button" onClick={close} disabled={pending}>取消</button>
          <button type="submit" className="button primary" disabled={pending || !content.trim()}>{pending ? '保存中…' : '保存'}</button>
        </div>
      </form>
    </Dialog>
  );
}
