import { Picker } from '../components/common/Picker';
import { Checkbox, Checkmark } from '../components/common/Checkbox';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useWorkbench } from '../contexts/WorkbenchContext';
import { Task, Priority, TaskStatus, SubTask } from '../types';
import {
  Plus,
  Search,
  CheckCircle2,
  Clock,
  Trash2,
  RotateCcw,
  Tag,
  Folder,
  Calendar,
  AlertCircle,
  Edit2,
  X,
  Archive,
} from 'lucide-react';
import { PriorityBadge } from '../components/common/Badge';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Dialog } from '../components/common/Dialog';
import { Disclosure } from '../components/common/Disclosure';
import { EmptyState } from '../components/common/EmptyState';

type TaskTab = 'all' | 'today' | 'in_progress' | 'overdue' | 'completed' | 'archived' | 'trash';
const baseCategories = ['工作', '代码', '学习', '生活'];
const scopeFor = (tab: TaskTab) => tab === 'trash' || tab === 'archived' ? tab : 'active';
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export const TasksPage: React.FC = () => {
  const { notes, openRecord, tasks, refreshTasks, showToast, today: todayStr, recordTarget, consumeRecordTarget } = useWorkbench();

  // Tab: all, today, in_progress, overdue, completed, trash
  const [activeTab, setActiveTab] = useState<TaskTab>('all');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedProject, setSelectedProject] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const actingRef = useRef(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  // Form State
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formCategory, setFormCategory] = useState('工作');
  const [customCategory, setCustomCategory] = useState('');
  const [formProject, setFormProject] = useState('');
  const [formPriority, setFormPriority] = useState<Priority>('medium');
  const [formStatus, setFormStatus] = useState<TaskStatus>('todo');
  const [formPlanDate, setFormPlanDate] = useState('');
  const [formDueDate, setFormDueDate] = useState('');
  const [formTagsStr, setFormTagsStr] = useState('');
  const [subtasks, setSubtasks] = useState<SubTask[]>([]);
  const [newSubtaskInput, setNewSubtaskInput] = useState('');

  // Confirm Modal
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);

  const scope = scopeFor(activeTab);
  const scopedTasks = useMemo(() => tasks.filter(t => scope === 'trash' ? t.is_deleted :
    !t.is_deleted && Boolean(t.is_archived) === (scope === 'archived')), [tasks, scope]);
  const allProjects = useMemo(() => [...new Set(scopedTasks.map(t => t.project).filter((p): p is string => !!p))], [scopedTasks]);
  const allCategories = useMemo(() => [...new Set([...baseCategories, ...scopedTasks.map(t => t.category).filter(Boolean)])], [scopedTasks]);

  // Date group label helper
  const getDateGroupLabel = (dateStr: string | null | undefined, today: string): string => {
    if (!dateStr) return '📋 未安排具体计划日期';
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const d = new Date(dateStr + 'T00:00:00');
    const weekday = weekdays[d.getDay()] || '';

    const todayD = new Date(today + 'T00:00:00');
    const diffDays = Math.round((d.getTime() - todayD.getTime()) / (1000 * 3600 * 24));

    if (diffDays === 0) return `今天 · ${dateStr} (${weekday})`;
    if (diffDays === 1) return `明天 · ${dateStr} (${weekday})`;
    if (diffDays === 2) return `后天 · ${dateStr} (${weekday})`;
    if (diffDays === -1) return `昨天 · ${dateStr} (既往遗留)`;
    if (diffDays < -1) return `既往遗留 · ${dateStr} (${weekday})`;
    return `计划 · ${dateStr} (${weekday})`;
  };

  // Filter & Sort tasks
  const filteredTasks = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    const list = scopedTasks.filter((t) => {
      if (activeTab === 'today' && (t.status === 'completed' || t.plan_date !== todayStr)) return false;
      if (activeTab === 'in_progress' && t.status !== 'in_progress') return false;
      if (activeTab === 'overdue' && (t.status === 'completed' || !t.plan_date || t.plan_date >= todayStr)) return false;
      if (activeTab === 'completed' && t.status !== 'completed') return false;
      if (selectedCategory && t.category !== selectedCategory) return false;
      if (selectedProject && t.project !== selectedProject) return false;
      // Search query
      if (term) {
        const matchTitle = t.title.toLowerCase().includes(term);
        const matchDesc = (t.description || '').toLowerCase().includes(term);
        const matchTags = (t.tags || []).some((tag) => tag.toLowerCase().includes(term));
        const matchProject = (t.project || '').toLowerCase().includes(term);
        if (!matchTitle && !matchDesc && !matchTags && !matchProject) return false;
      }

      return true;
    });

    const priorityWeight: Record<string, number> = {
      urgent: 1,
      high: 2,
      medium: 3,
      low: 4,
    };

    // Sort order:
    // 1. Completion status: uncompleted (0) goes to top, completed (1) sinks to bottom
    // 2. Date grouping: same plan_date stays together!
    //    For uncompleted: chronological order (overdue -> today -> tomorrow -> future -> no date)
    //    For completed: recent dates first
    // 3. Same date & status: priority (urgent > high > medium > low)
    // 4. Creation time DESC
    list.sort((a, b) => {
      const aDone = a.status === 'completed' ? 1 : 0;
      const bDone = b.status === 'completed' ? 1 : 0;
      if (aDone !== bDone) {
        return aDone - bDone;
      }

      // Same completion status: group identical dates together
      if (a.plan_date && b.plan_date) {
        if (a.plan_date !== b.plan_date) {
          if (aDone === 0) {
            return a.plan_date.localeCompare(b.plan_date);
          } else {
            return b.plan_date.localeCompare(a.plan_date);
          }
        }
      } else if (a.plan_date && !b.plan_date) {
        return -1;
      } else if (!a.plan_date && b.plan_date) {
        return 1;
      }

      // Same date & status: priority
      const aPrio = priorityWeight[a.priority] || 3;
      const bPrio = priorityWeight[b.priority] || 3;
      if (aPrio !== bPrio) {
        return aPrio - bPrio;
      }

      return (b.created_at || '').localeCompare(a.created_at || '');
    });

    return list;
  }, [scopedTasks, activeTab, selectedCategory, selectedProject, searchQuery, todayStr]);

  // Open modal for Create
  const handleOpenCreate = () => {
    setEditingTask(null);
    setFormTitle('');
    setFormDesc('');
    setFormCategory('工作');
    setCustomCategory('');
    setFormProject('');
    setFormPriority('medium');
    setFormStatus('todo');
    setFormPlanDate(todayStr);
    setFormDueDate('');
    setFormTagsStr('');
    setSubtasks([]);
    setNewSubtaskInput('');
    setModalOpen(true);
  };

  // Open modal for Edit
  const handleOpenEdit = (task: Task) => {
    setEditingTask(task);
    setFormTitle(task.title);
    setFormDesc(task.description || '');
    setFormCategory(baseCategories.includes(task.category) ? task.category : '自定义');
    setCustomCategory(baseCategories.includes(task.category) ? '' : task.category);
    setFormProject(task.project || '');
    setFormPriority(task.priority);
    setFormStatus(task.status);
    setFormPlanDate(task.plan_date || '');
    setFormDueDate(task.due_date || '');
    setFormTagsStr((task.tags || []).join(', '));
    setSubtasks(task.subtasks || []);
    setNewSubtaskInput('');
    setModalOpen(true);
  };

  useEffect(() => {
    if (recordTarget?.page !== 'tasks') return;
    const hit = tasks.find(item => item.id === recordTarget.id && !item.is_deleted);
    if (hit) {
      setActiveTab(hit.is_archived ? 'archived' : 'all');
      setSelectedCategory('');
      setSelectedProject('');
      setSearchQuery('');
      handleOpenEdit(hit);
    } else {
      showToast('找不到这条记录', 'info');
    }
    consumeRecordTarget(recordTarget);
  }, [recordTarget, tasks, consumeRecordTarget, showToast]);

  const sourceNote = editingTask?.source_note_id && notes.find(note => note.id === editingTask.source_note_id);
  const runAction = async (work: () => Promise<void>, failPrefix: string) => {
    if (actingRef.current) return;
    actingRef.current = true;
    try {
      await work();
    } catch (error) {
      showToast(`${failPrefix}: ${errorText(error)}`, 'error');
    } finally {
      actingRef.current = false;
    }
  };

  const archive = (task: Task) => runAction(async () => {
    await window.electronAPI.tasks.update(task.id, { is_archived: task.is_archived ? 0 : 1 });
    await refreshTasks();
    showToast(task.is_archived ? '已移回任务列表' : '任务已归档');
  }, '归档失败');

  // Toggle task completion
  const handleToggleTaskStatus = (task: Task) => runAction(async () => {
    const newStatus = task.status === 'completed' ? 'todo' : 'completed';
    await window.electronAPI.tasks.toggleStatus(task.id, newStatus);
    await refreshTasks();
    showToast(newStatus === 'completed' ? '任务已完成！' : '已取消完成，恢复为待办');
  }, '操作失败');

  // Quick update task plan date
  const handleQuickUpdateDate = (taskId: string, newDate: string) => runAction(async () => {
    await window.electronAPI.tasks.update(taskId, { plan_date: newDate || null });
    await refreshTasks();
    showToast(newDate ? `计划日期已修改为 ${newDate}` : '已清除计划日期');
  }, '修改日期失败');

  // Toggle Subtask
  const handleToggleSubtask = (idx: number) => {
    setSubtasks((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, completed: !s.completed } : s))
    );
  };

  // Add Subtask
  const handleAddSubtask = () => {
    if (!newSubtaskInput.trim()) return;
    const newSub: SubTask = {
      id: crypto.randomUUID(),
      title: newSubtaskInput.trim(),
      completed: false,
    };
    setSubtasks((prev) => [...prev, newSub]);
    setNewSubtaskInput('');
  };

  // Delete Subtask
  const handleDeleteSubtask = (idx: number) => {
    setSubtasks((prev) => prev.filter((_, i) => i !== idx));
  };

  // Save Task (Create or Update)
  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    if (!formTitle.trim()) {
      showToast('请输入任务标题', 'info');
      return;
    }

    const category = formCategory === '自定义' ? (customCategory.trim() || '其他') : formCategory;
    const tags = formTagsStr
      .split(/[,，\s]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const taskPayload = {
      title: formTitle.trim(),
      description: formDesc.trim(),
      category,
      project: formProject.trim() || null,
      priority: formPriority,
      status: formStatus,
      plan_date: formPlanDate || null,
      due_date: formDueDate || null,
      tags,
      subtasks,
    };

    savingRef.current = true;
    setSaving(true);
    try {
      if (editingTask) {
        await window.electronAPI.tasks.update(editingTask.id, taskPayload);
        showToast('任务已更新');
      } else {
        await window.electronAPI.tasks.create(taskPayload);
        showToast('新任务创建成功');
      }
      setModalOpen(false);
      await refreshTasks();
    } catch (error) {
      showToast(`保存失败: ${errorText(error)}`, 'error');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // Delete to Trash
  const handleDeleteTask = (id: string) => runAction(async () => {
    await window.electronAPI.tasks.delete(id, false);
    await refreshTasks();
    showToast('任务已移至回收站（可随时恢复）');
  }, '删除失败');

  // Restore from Trash
  const handleRestoreTask = (id: string) => runAction(async () => {
    await window.electronAPI.tasks.restore(id);
    await refreshTasks();
    showToast('任务已成功恢复！');
  }, '恢复失败');

  // Permanent Delete
  const handlePermanentDelete = async (id: string) => {
    try {
      await window.electronAPI.tasks.delete(id, true);
      await refreshTasks();
      showToast('任务已彻底删除');
      setConfirmDeleteId(null);
    } catch (error) {
      showToast(`删除失败: ${errorText(error)}`, 'error');
    }
  };

  // Empty Trash
  const handleEmptyTrash = async () => {
    try {
      await window.electronAPI.tasks.emptyTrash();
      await refreshTasks();
      showToast('回收站已清空');
      setConfirmEmptyTrash(false);
    } catch (error) {
      showToast(`清空失败: ${errorText(error)}`, 'error');
    }
  };

  // Counts for tabs
  const tabCounts = useMemo(() => {
    const counts = { all: 0, today: 0, in_progress: 0, overdue: 0, completed: 0, archived: 0, trash: 0 };
    for (const task of tasks) {
      if (task.is_deleted) counts.trash++;
      else if (task.is_archived) counts.archived++;
      else {
        counts.all++;
        if (task.status === 'completed') counts.completed++;
        else {
          if (task.status === 'in_progress') counts.in_progress++;
          if (task.plan_date === todayStr) counts.today++;
          if (task.plan_date && task.plan_date < todayStr) counts.overdue++;
        }
      }
    }
    return counts;
  }, [tasks, todayStr]);

  return (
    <div className="page-container legacy-page space-y-4 tasks-page">
      <header className="page-heading">
        <h2>任务与项目</h2>
        <button type="button" onClick={handleOpenCreate} className="button primary">
          <Plus size={17} />新建任务
        </button>
      </header>

      {/* Tabs & Filters */}
      <div className="surface p-3.5 space-y-3">
        {/* Navigation Tabs */}
        <div className="flex items-center justify-between flex-wrap gap-2 border-b border-rule pb-3">
          <div data-tabs className="flex flex-wrap items-center gap-1 text-xs">
            {[
              { id: 'all', label: '全部任务', count: tabCounts.all },
              { id: 'today', label: '今日待办', count: tabCounts.today },
              { id: 'in_progress', label: '进行中', count: tabCounts.in_progress },
              { id: 'overdue', label: '遗留待处理', count: tabCounts.overdue, highlight: tabCounts.overdue > 0 },
              { id: 'completed', label: '已完成回顾', count: tabCounts.completed },
              { id: 'archived', label: '已归档', count: tabCounts.archived },
              { id: 'trash', label: '回收站', count: tabCounts.trash },
            ].map((tab) => (
              <button
                type="button"
                key={tab.id}
                aria-pressed={activeTab === tab.id}
                onClick={() => {
                  const next = tab.id as TaskTab;
                  if (scopeFor(next) !== scope) { setSelectedCategory(''); setSelectedProject(''); }
                  setActiveTab(next);
                }}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-action-soft text-action-ink font-semibold'
                    : 'text-secondary hover:bg-wash'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-xs px-1.5 py-0.5 rounded-full font-bold ${
                    tab.highlight
                      ? 'bg-warning-soft text-warning-ink'
                      : activeTab === tab.id
                      ? 'bg-action-soft text-action-ink'
                      : 'bg-wash text-secondary'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {activeTab === 'trash' && tabCounts.trash > 0 && (
            <button
              type="button"
              onClick={() => setConfirmEmptyTrash(true)}
              className="px-3 py-1 text-xs text-danger-ink hover:bg-danger-soft rounded-lg font-medium transition-colors border border-danger-line"
            >
              清空回收站
            </button>
          )}
        </div>

        {/* Filters and Search Bar */}
        <div className="flex flex-col sm:flex-row items-center gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 text-secondary absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索任务标题、描述、标签或项目..."
              className="w-full bg-wash border border-stroke rounded-lg pl-9 pr-8 py-1.5 text-xs text-ink placeholder-secondary focus:outline-none focus:ring-2 focus:ring-action-line focus:border-action-line"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="清除任务搜索"
                className="absolute right-2.5 top-2 text-secondary hover:text-ink transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Category Filter */}
          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <span className="text-xs text-secondary shrink-0">分类:</span>
            <Picker searchable aria-label="筛选任务分类"
              value={selectedCategory}
              onValueChange={value => setSelectedCategory(value)}
              className="bg-wash border border-stroke rounded-lg px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-action-line"
            >
              <option value="">全部分类</option>
              {allCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Picker>
          </div>

          {/* Project Filter */}
          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <span className="text-xs text-secondary shrink-0">项目:</span>
            <Picker searchable aria-label="筛选项目"
              value={selectedProject}
              onValueChange={value => setSelectedProject(value)}
              className="bg-wash border border-stroke rounded-lg px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-action-line"
            >
              <option value="">全部项目</option>
              {allProjects.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Picker>
          </div>
        </div>
      </div>

      {/* Task List */}
      <div className="space-y-2.5">
        {filteredTasks.length === 0 ? (
          <EmptyState
            title="暂无匹配的任务"
            description={
              activeTab === 'trash'
                ? '回收站目前是空的'
                : '没有找到符合当前条件或搜索词的任务，点击“新建任务”开始记录吧！'
            }
            actionText={activeTab !== 'trash' ? '新建任务' : undefined}
            onAction={activeTab !== 'trash' ? handleOpenCreate : undefined}
          />
        ) : (
          filteredTasks.map((task, index) => {
            const isCompleted = task.status === 'completed';
            const isOverdue = !isCompleted && task.plan_date && task.plan_date < todayStr;
            const completedSubtasksCount = (task.subtasks || []).filter((s) => s.completed).length;

            const prevTask = index > 0 ? filteredTasks[index - 1] : null;
            const prevCompleted = prevTask ? prevTask.status === 'completed' : false;

            // Date group header for uncompleted tasks (when on tabs with multiple dates)
            const showDateHeader = !isCompleted && activeTab !== 'today' && (index === 0 || prevCompleted || task.plan_date !== prevTask?.plan_date);

            // Divider before completed tasks
            const showCompletedDivider = activeTab !== 'completed' && activeTab !== 'trash' && isCompleted && (!prevTask || !prevCompleted);

            return (
              <React.Fragment key={task.id}>
                {showDateHeader && (
                  <div className="pt-2 pb-0.5 flex items-center justify-between">
                    <span className="text-xs font-bold text-ink flex items-center gap-1.5 bg-wash border border-stroke px-2.5 py-1 rounded-lg shadow-2xs">
                      <Calendar className="w-3.5 h-3.5 text-action-ink" />
                      <span>{getDateGroupLabel(task.plan_date, todayStr)}</span>
                    </span>
                  </div>
                )}

                {showCompletedDivider && (
                  <div className="pt-4 pb-2 flex items-center gap-3">
                    <div className="h-px bg-raised flex-1" />
                    <span className="flex items-center gap-1.5 px-3 py-1 bg-wash rounded-full text-secondary font-semibold text-xs shadow-2xs">
                      <CheckCircle2 className="w-3.5 h-3.5 text-success-ink" />
                      <span>已完成任务 ({filteredTasks.length - index}) · 自动沉底</span>
                    </span>
                    <div className="h-px bg-raised flex-1" />
                  </div>
                )}

                <div
                  className={`bg-pane rounded-xl border p-4 shadow-sm transition-colors ${
                    isCompleted
                      ? 'border-stroke bg-wash opacity-75'
                      : isOverdue
                      ? 'border-warning-line'
                      : 'border-stroke hover:border-action-line'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    {/* Left: Checkbox & Info */}
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      {activeTab !== 'trash' && (
                        <button
                          type="button"
                          aria-label={`${isCompleted ? '取消完成' : '完成'} ${task.title}`}
                          aria-pressed={isCompleted}
                          onClick={() => handleToggleTaskStatus(task)}
                          className="task-status-control mt-0.5 shrink-0"
                        >
                          <Checkmark />
                        </button>
                      )}

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3
                            className={`text-sm font-semibold truncate ${
                              isCompleted ? 'line-through text-secondary' : 'text-ink'
                            }`}
                          >
                            {task.title}
                          </h3>

                          <PriorityBadge priority={task.priority} />

                          <span className="text-xs font-medium text-secondary bg-wash px-2 py-0.5 rounded">
                            {task.category}
                          </span>

                          {task.project && (
                            <span className="text-xs font-semibold text-action-ink bg-action-soft px-2 py-0.5 rounded border border-action-line flex items-center gap-1">
                              <Folder className="w-3 h-3" />
                              {task.project}
                            </span>
                          )}

                          {isOverdue && (
                            <span className="text-xs font-bold text-warning-ink bg-warning-soft px-1.5 py-0.5 rounded flex items-center gap-1">
                              <AlertCircle className="w-3 h-3" />
                              遗留待处理
                            </span>
                          )}
                        </div>

                        {task.description && (
                          <p className="text-xs text-secondary mt-1.5 leading-relaxed">
                            {task.description}
                          </p>
                        )}

                        {/* Dates and Tags */}
                        <div className="mt-2.5 flex items-center gap-3 text-xs text-secondary flex-wrap">
                          {/* Quick Interactive plan_date input & display */}
                          <div
                            className="flex items-center gap-1.5 bg-wash hover:bg-action-soft border border-stroke hover:border-action-line px-2 py-0.5 rounded-md transition-colors group/date cursor-pointer"
                            title="点击可直接快捷修改计划日期，相同日期的任务会自动排在一起"
                          >
                            <Calendar className="w-3 h-3 text-secondary group-hover/date:text-action-ink" />
                            <span className="text-secondary group-hover/date:text-action-ink font-medium">计划:</span>
                            <input
                              type="date"
                              value={task.plan_date || ''}
                              aria-label={`${task.title} 的计划日期`}
                              onChange={(e) => handleQuickUpdateDate(task.id, e.target.value)}
                              className="bg-transparent border-0 p-0 text-xs text-ink font-medium group-hover/date:text-action-ink focus:outline-none cursor-pointer"
                            />
                          </div>

                        {task.due_date && (
                          <span className="flex items-center gap-1 text-secondary">
                            <Clock className="w-3 h-3" />
                            截止: {task.due_date}
                          </span>
                        )}

                        {task.completed_at && (
                          <span className="text-success-ink font-medium">
                            完成于: {new Date(task.completed_at).toLocaleString("zh-CN")}
                          </span>
                        )}

                        {task.tags && task.tags.length > 0 && (
                          <div className="flex items-center gap-1">
                            <Tag className="w-3 h-3 text-secondary" />
                            {task.tags.map((tag) => (
                              <span key={tag} className="text-secondary bg-wash px-1.5 py-0.5 rounded">
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Subtasks checklist */}
                      {task.subtasks && task.subtasks.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-rule space-y-1">
                          <div className="text-xs font-semibold text-secondary">
                            子任务进度 ({completedSubtasksCount}/{task.subtasks.length})
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {task.subtasks.map((st, i) => (
                              <div
                                key={st.id || i}
                                className="flex items-center gap-2 text-xs text-secondary bg-wash px-2 py-1 rounded"
                              >
                                <span className={st.completed ? 'text-success-ink' : 'text-secondary'}>
                                  {st.completed ? '✓' : '○'}
                                </span>
                                <span className={`truncate ${st.completed ? 'line-through text-secondary' : ''}`}>
                                  {st.title}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Actions */}
                  <div className="flex items-center gap-1 shrink-0">
                    {activeTab !== 'trash' ? (
                      <>
                        <button type="button" className="icon-button" title={task.is_archived?'取消归档':'归档任务'} aria-label={task.is_archived?'取消归档':'归档任务'} onClick={()=>void archive(task)}><Archive size={16}/></button>
                        <button
                          type="button"
                          title="编辑任务"
                          onClick={() => handleOpenEdit(task)}
                          className="p-1.5 text-secondary hover:text-action-ink hover:bg-action-soft rounded-lg transition-colors"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="移入回收站"
                          onClick={() => void handleDeleteTask(task.id)}
                          className="p-1.5 text-secondary hover:text-danger-ink hover:bg-danger-soft rounded-lg transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          title="恢复任务"
                          onClick={() => void handleRestoreTask(task.id)}
                          className="button small text-action-ink bg-action-soft border-action-line"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>恢复</span>
                        </button>
                        <button
                          type="button"
                          title="彻底删除"
                          onClick={() => setConfirmDeleteId(task.id)}
                          className="p-1.5 text-secondary hover:text-danger-ink hover:bg-danger-soft rounded-lg transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </React.Fragment>
          );
        })
        )}
      </div>

      {/* Task Create/Edit Modal */}
      {modalOpen && (
        <Dialog title={editingTask ? '编辑任务' : '新建任务'} onClose={() => { if (!saving) setModalOpen(false); }} className="form-dialog">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-rule flex items-center justify-between bg-wash">
              <h3 className="text-base font-bold text-ink">
                {editingTask ? '编辑任务' : '新建任务'}
              </h3>
              <button
                type="button"
                onClick={() => { if (!saving) setModalOpen(false); }}
                aria-label="关闭任务编辑器"
                className="icon-button"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            {editingTask?.source_note_id && <div className="note-source">
            {sourceNote && !sourceNote.is_deleted ? <button type="button" className="text-action" onClick={()=>void openRecord('notes',sourceNote.id)}>查看来源笔记 · {sourceNote.title || '无标题笔记'}</button>
              : <span>来源笔记已删除</span>}
          </div>}
          <form onSubmit={handleSaveTask} className="p-6 overflow-y-auto space-y-4 flex-1">
              {/* Title */}
              <div>
                <label htmlFor="task-title" className="block text-xs font-semibold text-ink mb-1">
                  任务标题 <span className="text-danger-ink">*</span>
                </label>
                <input id="task-title"
                  type="text"
                  required
                  value={formTitle}
                  aria-label="任务标题"
                  data-initial-focus
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="例如：重构客户数据导出服务并补充单测"
                  className="w-full bg-wash border border-stroke rounded-lg px-3.5 py-2 text-xs text-ink placeholder-secondary focus:outline-none focus:ring-2 focus:ring-action-line focus:border-action-line"
                />
              </div>

              {/* Description */}
              <div>
                <label htmlFor="task-description" className="block text-xs font-semibold text-ink mb-1">
                  详细说明 (可选)
                </label>
                <textarea id="task-description"
                  rows={3}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="补充背景、关键步骤或预期验收指标..."
                  className="w-full bg-wash border border-stroke rounded-lg px-3.5 py-2 text-xs text-ink placeholder-secondary focus:outline-none focus:ring-2 focus:ring-action-line focus:border-action-line resize-none"
                />
              </div>

              {/* Category & Project */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">分类</label>
                  <Picker aria-label="任务分类"
                    value={formCategory}
                    onValueChange={setFormCategory}
                    className="bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-action-line w-full"
                  >
                    <option value="工作">工作</option>
                    <option value="代码">代码</option>
                    <option value="学习">学习</option>
                    <option value="生活">生活</option>
                    <option value="自定义">自定义...</option>
                  </Picker>
                  <Disclosure open={formCategory === '自定义'}>
                    <div className="pt-2">
                      <input
                        type="text"
                        aria-label="分类名称"
                        placeholder="分类名称"
                        value={customCategory}
                        disabled={formCategory !== '自定义'}
                        onChange={(e) => setCustomCategory(e.target.value)}
                        className="bg-wash border border-stroke rounded-lg px-2.5 py-2 text-xs text-ink w-full"
                      />
                    </div>
                  </Disclosure>
                </div>

                <div>
                  <label htmlFor="task-project" className="block text-xs font-semibold text-ink mb-1">所属项目 (可选)</label>
                  <input id="task-project"
                    type="text"
                    value={formProject}
                    onChange={(e) => setFormProject(e.target.value)}
                    placeholder="例如：销售管理系统"
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink placeholder-secondary focus:outline-none focus:ring-2 focus:ring-action-line"
                  />
                </div>
              </div>

              {/* Priority & Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">优先级</label>
                  <Picker aria-label="优先级"
                    value={formPriority}
                    onValueChange={value => setFormPriority(value as Priority)}
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-action-line"
                  >
                    <option value="urgent">🔴 紧急</option>
                    <option value="high">🟠 高优先</option>
                    <option value="medium">🔵 中等</option>
                    <option value="low">⚪ 普通</option>
                  </Picker>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">状态</label>
                  <Picker aria-label="任务状态"
                    value={formStatus}
                    onValueChange={value => setFormStatus(value as TaskStatus)}
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-action-line"
                  >
                    <option value="todo">待办 (Todo)</option>
                    <option value="in_progress">进行中 (In Progress)</option>
                    <option value="completed">已完成 (Completed)</option>
                  </Picker>
                </div>
              </div>

              {/* Plan Date & Due Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="task-plan" className="block text-xs font-semibold text-ink mb-1">计划日期</label>
                  <input id="task-plan"
                    type="date"
                    value={formPlanDate}
                    onChange={(e) => setFormPlanDate(e.target.value)}
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-action-line"
                  />
                </div>

                <div>
                  <label htmlFor="task-due" className="block text-xs font-semibold text-ink mb-1">截止日期 (可选)</label>
                  <input id="task-due"
                    type="date"
                    value={formDueDate}
                    onChange={(e) => setFormDueDate(e.target.value)}
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-action-line"
                  />
                </div>
              </div>

              {/* Tags */}
              <div>
                <label htmlFor="task-tags" className="block text-xs font-semibold text-ink mb-1">
                  标签 (多个用逗号或空格隔开)
                </label>
                <input id="task-tags"
                  type="text"
                  value={formTagsStr}
                  onChange={(e) => setFormTagsStr(e.target.value)}
                  placeholder="例如：后端, 重构, v1.2"
                  className="w-full bg-wash border border-stroke rounded-lg px-3.5 py-2 text-xs text-ink placeholder-secondary focus:outline-none focus:ring-2 focus:ring-action-line"
                />
              </div>

              {/* Subtasks */}
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">子任务清单</label>
                <div className="space-y-1.5 mb-2">
                  {subtasks.map((st, i) => (
                    <div
                      key={st.id || i}
                      className="flex items-center justify-between gap-2 bg-wash px-3 py-1.5 rounded-lg border border-stroke"
                    >
                      <Checkbox aria-label={`完成子任务 ${st.title}`} checked={st.completed} onChange={() => handleToggleSubtask(i)} />
                      <span className={`text-xs flex-1 truncate ${st.completed ? 'line-through text-secondary' : 'text-ink'}`}>
                        {st.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteSubtask(i)}
                        aria-label={`删除子任务 ${st.title}`}
                        className="text-secondary hover:text-danger-ink p-0.5"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSubtaskInput}
                    onChange={(e) => setNewSubtaskInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        handleAddSubtask();
                      }
                    }}
                    placeholder="输入子任务后回车或点击添加..."
                    className="flex-1 bg-wash border border-stroke rounded-lg px-3 py-1.5 text-xs text-ink placeholder-secondary focus:outline-none focus:ring-2 focus:ring-action-line"
                  />
                  <button
                    type="button"
                    onClick={handleAddSubtask}
                    className="button small"
                  >
                    添加
                  </button>
                </div>
              </div>

              {/* Buttons */}
              <div className="pt-3 border-t border-rule flex justify-end gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => { if (!saving) setModalOpen(false); }}
                  className="button"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="button primary"
                >
                  {saving ? '保存中…' : '保存任务'}
                </button>
              </div>
            </form>
        </Dialog>
      )}

      {/* Confirm Permanent Delete Modal */}
      <ConfirmModal
        isOpen={Boolean(confirmDeleteId)}
        title="彻底删除任务"
        message="确定要彻底删除该任务吗？此操作无法撤销。"
        isDanger={true}
        confirmText="彻底删除"
        onConfirm={async () => { if (confirmDeleteId) await handlePermanentDelete(confirmDeleteId); }}
        onCancel={() => setConfirmDeleteId(null)}
      />

      {/* Confirm Empty Trash Modal */}
      <ConfirmModal
        isOpen={confirmEmptyTrash}
        title="清空回收站"
        message="确定要清空回收站中的所有任务吗？清空后将无法恢复。"
        isDanger={true}
        confirmText="清空"
        onConfirm={handleEmptyTrash}
        onCancel={() => setConfirmEmptyTrash(false)}
      />
    </div>
  );
};
