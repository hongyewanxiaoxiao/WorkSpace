import { availableQuota } from '../lib/quota';
import React, { useMemo, useRef, useState } from 'react';
import { ArrowRight, Bot, CalendarHeart, ClipboardList, NotebookPen, Plus, RotateCcw, Search } from 'lucide-react';
import { Checkmark } from '../components/common/Checkbox';
import { useWorkbench } from '../contexts/WorkbenchContext';
import { formatDateYMD, getGreeting } from '../lib/lunar';
import { Task } from '../types';
import { PriorityBadge } from '../components/common/Badge';
import { DashboardLedger } from '../ledger/Insights';

const priorities = { urgent: 0, high: 1, medium: 2, low: 3 };

export const DashboardPage: React.FC = () => {
  const { today, tasks, notes, familyMembers, aiProviders, userProfile, openSearch, openRecord,
    setCurrentTab, refreshTasks, showToast } = useWorkbench();
  const [search, setSearch] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const operating = useRef(false);
  const greeting = getGreeting().split('，')[0];
  const { planned, overdue } = useMemo(() => {
    const active = tasks.filter(task => !task.is_deleted && !task.is_archived);
    return {
      planned: active.filter(task => task.plan_date === today).sort((a, b) =>
        Number(a.status === 'completed') - Number(b.status === 'completed') ||
        (priorities[a.priority] ?? 4) - (priorities[b.priority] ?? 4),
      ),
      overdue: active.filter(task => task.status !== 'completed' && task.plan_date && task.plan_date < today),
    };
  }, [tasks, today]);
  const completed = planned.filter(task => task.status === 'completed').length;
  const upcoming = familyMembers.filter(member => (member.days_remaining ?? -1) >= 0 && member.days_remaining! <= 14);
  const pinned = notes.filter(note => !note.is_deleted && !note.is_archived && note.is_pinned);

  const runTask = async (id: string, work: () => Promise<unknown>) => {
    if (operating.current) return;
    operating.current = true;
    setBusy(id);
    try {
      await work();
      await refreshTasks();
    } catch (error) {
      showToast(`任务操作未完成：${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setBusy(null);
      operating.current = false;
    }
  };

  const addTask = (event: React.FormEvent) => {
    event.preventDefault();
    const title = taskTitle.trim();
    if (!title) return;
    void runTask('new', async () => {
      await window.electronAPI.tasks.create({ title, status: 'todo', plan_date: formatDateYMD(new Date()) });
      setTaskTitle(current => current === taskTitle ? '' : current);
      showToast('已添加今日任务');
    });
  };

  const toggle = (task: Task) => runTask(task.id, () =>
    window.electronAPI.tasks.toggleStatus(task.id, task.status === 'completed' ? 'todo' : 'completed'),
  );

  return (
    <div className="page-container dashboard">
      <section className="dashboard-hero" aria-label="今日总览">
        <div className="hero-content">
          <h2>{greeting}，{userProfile?.nickname || '欢迎回来'}</h2>
          <form className="hero-search" onSubmit={event => { event.preventDefault(); openSearch(search.trim()); }}>
            <Search size={22} />
            <input value={search} aria-label="搜索工作台" placeholder="搜索任务、随手记、纪念日或账本"
              onChange={event => setSearch(event.target.value)} />
            <kbd>Ctrl K</kbd>
            <button type="submit" aria-label="开始搜索"><Search size={19} /></button>
          </form>
        </div>
      </section>

      <div className="dashboard-columns">
        <section className="surface today-panel">
          <div className="section-heading">
            <span className="section-icon"><ClipboardList size={19} /></span>
            <h3>今日任务</h3>
            <button type="button" className="text-action" onClick={() => void setCurrentTab('tasks')}>查看全部 <ArrowRight size={15} /></button>
          </div>
          <div className="day-progress">
            <span className="day-progress-bar" role="progressbar" aria-label="今日任务完成进度" aria-valuenow={completed} aria-valuemax={planned.length||1} aria-valuemin={0}>
                <i style={{transform:`scaleX(${completed/(planned.length||1)})`}}/></span>
            <span><strong>{completed}</strong> / {planned.length} 已完成</span>
          </div>
          <ul className="task-rows">
            {planned.length === 0 && <li className="row-empty">今天还没有安排任务</li>}
            {planned.map(task => (
              <li key={task.id} className="dashboard-task">
                <button type="button" className="task-check" aria-pressed={task.status === 'completed'}
                  aria-label={task.status === 'completed' ? `取消完成 ${task.title}` : `完成 ${task.title}`}
                  disabled={busy !== null} onClick={() => void toggle(task)}>
                  <Checkmark />
                </button>
                <button type="button" className="dashboard-task-title" data-completed={task.status === 'completed'}
                  onClick={() => void openRecord('tasks', task.id)}>{task.title}</button>
                {task.subtasks.length > 0 && (
                  <small className="muted">{task.subtasks.filter(item => item.completed).length}/{task.subtasks.length} 子任务</small>
                )}
                <PriorityBadge priority={task.priority} />
              </li>
            ))}
          </ul>
          <form className="inline-task" onSubmit={addTask}>
            <input aria-label="今日任务标题" placeholder="添加今日任务" value={taskTitle} onChange={event => setTaskTitle(event.target.value)} />
            <button type="submit" className="button primary" disabled={!taskTitle.trim() || busy !== null}>
              <Plus size={16} />{busy === 'new' ? '添加中…' : '添加'}
            </button>
          </form>
          {overdue.length > 0 && (
            <div className="overdue-panel">
              <h4>待顺延 <span>{overdue.length}</span></h4>
              <ul className="task-rows">
                {overdue.map(task => (
                  <li key={task.id} className="dashboard-task">
                    <button type="button" className="dashboard-task-title" onClick={() => void openRecord('tasks', task.id)}>{task.title}</button>
                    <small className="muted">{task.plan_date}</small>
                    <button className="button small" type="button" disabled={busy !== null}
                      onClick={() => void runTask(task.id, () => window.electronAPI.tasks.update(task.id, { plan_date: formatDateYMD(new Date()) }))}>
                      <RotateCcw size={14} />顺延至今日
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <div className="dashboard-aside">
          <DashboardLedger />
          <section className="surface">
            <div className="section-heading">
              <span className="section-icon rose"><CalendarHeart size={18} /></span>
              <h3>近期纪念日</h3>
              <button type="button" className="icon-button" aria-label="查看纪念日" onClick={() => void setCurrentTab('family')}><ArrowRight size={17} /></button>
            </div>
            {upcoming.length === 0 && <p className="row-empty">未来两周没有纪念日</p>}
            {upcoming.slice(0, 4).map(member => (
              <button type="button" className="summary-row" key={member.id} onClick={() => void openRecord('family', member.id)}>
                <span><strong>{member.is_anniversary ? member.name : `${member.name}的生日`}</strong><small>{member.next_date}</small></span>
                <span className="day-chip">{member.days_remaining === 0 ? '今天' : `${member.days_remaining} 天后`}</span>
              </button>
            ))}
          </section>
          <section className="surface">
            <div className="section-heading">
              <span className="section-icon amber"><NotebookPen size={18} /></span>
              <h3>置顶笔记</h3>
              <button type="button" className="icon-button" aria-label="查看随手记" onClick={() => void setCurrentTab('notes')}><ArrowRight size={17} /></button>
            </div>
            {pinned.length === 0 && <p className="row-empty">还没有置顶笔记</p>}
            {pinned.slice(0, 3).map(note => (
              <button type="button" className="summary-row" key={note.id} onClick={() => void openRecord('notes', note.id)}>
                <span><strong>{note.title || '无标题笔记'}</strong><small>{note.content || note.category}</small></span>
                <ArrowRight size={15} />
              </button>
            ))}
          </section>
          {aiProviders.length > 0 && (
            <section className="surface">
              <div className="section-heading">
                <span className="section-icon"><Bot size={18} /></span>
                <h3>AI 额度</h3>
                <button type="button" className="icon-button" aria-label="打开 AI 控制台" onClick={() => void setCurrentTab('ai-console')}><ArrowRight size={17} /></button>
              </div>
              {aiProviders.slice(0, 3).map(provider => (
                <button type="button" className="summary-row" key={provider.id} onClick={() => void openRecord('ai-console', provider.id)}>
                  <span><strong>{provider.name}</strong><small>{provider.model_name}</small></span>
                  <span className="day-chip">{availableQuota(provider)} 次可用</span>
                </button>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
