import React, { useState, useEffect, useMemo } from 'react';
import { useWorkbench } from '../contexts/WorkbenchContext';
import { AIProvider, AIProviderType } from '../types';
import {
  Bot,
  Sparkles,
  ExternalLink,
  Clock,
  RotateCcw,
  Plus,
  Edit2,
  Trash2,
  Pin,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Zap,
  Sliders,
  X,
  Play,
  ArrowUpRight,
  TrendingUp,
} from 'lucide-react';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Dialog } from '../components/common/Dialog';
import { EmptyState } from '../components/common/EmptyState';

// Preset Templates
const PRESET_TEMPLATES = [
  {
    type: 'openai' as AIProviderType,
    name: 'OpenAI / ChatGPT Plus',
    icon: '🤖',
    color: 'emerald',
    website_url: 'https://chatgpt.com',
    model_name: 'o1 / o3-mini / GPT-4o',
    window_5h_hours: 5,
    limit_5h: 40,
    limit_weekly: 250,
    notes: 'o1 模型按周额度计算；GPT-4o 具备 3~5 小时滚动重置机制。',
  },
  {
    type: 'deepseek' as AIProviderType,
    name: 'DeepSeek (深度求索)',
    icon: '🐋',
    color: 'blue',
    website_url: 'https://chat.deepseek.com',
    model_name: 'DeepSeek-R1 (推理) / V3',
    window_5h_hours: 5,
    limit_5h: 30,
    limit_weekly: 200,
    notes: '国产高智大模型，支持 R1 深度思考推理。高峰期提供动态额度保护。',
  },
  {
    type: 'gemini' as AIProviderType,
    name: 'Google Gemini (Advanced)',
    icon: '✨',
    color: 'indigo',
    website_url: 'https://gemini.google.com',
    model_name: 'Gemini 2.0 Flash / 1.5 Pro',
    window_5h_hours: 5,
    limit_5h: 50,
    limit_weekly: 350,
    notes: '超长上下文窗口，支持原生多模态视频、音频与代码理解。',
  },
  {
    type: 'claude' as AIProviderType,
    name: 'Claude (Anthropic)',
    icon: '🧡',
    color: 'amber',
    website_url: 'https://claude.ai',
    model_name: 'Claude 3.5 Sonnet',
    window_5h_hours: 5,
    limit_5h: 45,
    limit_weekly: 300,
    notes: '高质量长代码生成与严谨文字逻辑，每 5 小时滚动重置提问配额。',
  },
];

const COLOR_MAP: Record<string, { bg: string; border: string; text: string; ring: string; badge: string; bar: string }> = {
  emerald: {
    bg: 'bg-emerald-50/50',
    border: 'border-emerald-200',
    text: 'text-emerald-800',
    ring: 'focus:ring-emerald-500/20',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    bar: 'bg-emerald-500',
  },
  blue: {
    bg: 'bg-blue-50/50',
    border: 'border-blue-200',
    text: 'text-blue-800',
    ring: 'focus:ring-blue-500/20',
    badge: 'bg-blue-100 text-blue-800 border-blue-200',
    bar: 'bg-blue-500',
  },
  indigo: {
    bg: 'bg-indigo-50/50',
    border: 'border-indigo-200',
    text: 'text-indigo-800',
    ring: 'focus:ring-indigo-500/20',
    badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    bar: 'bg-indigo-500',
  },
  amber: {
    bg: 'bg-amber-50/50',
    border: 'border-amber-200',
    text: 'text-amber-800',
    ring: 'focus:ring-amber-500/20',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    bar: 'bg-amber-500',
  },
  purple: {
    bg: 'bg-purple-50/50',
    border: 'border-purple-200',
    text: 'text-purple-800',
    ring: 'focus:ring-purple-500/20',
    badge: 'bg-purple-100 text-purple-800 border-purple-200',
    bar: 'bg-purple-500',
  },
  rose: {
    bg: 'bg-rose-50/50',
    border: 'border-rose-200',
    text: 'text-rose-800',
    ring: 'focus:ring-rose-500/20',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    bar: 'bg-rose-500',
  },
};

export const AIConsolePage: React.FC = () => {
  const { aiProviders, refreshAIProviders, showToast, recordTarget, consumeRecordTarget } = useWorkbench();

  // Real-time ticking every second for countdowns
  const [nowTime, setNowTime] = useState<number>(Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNowTime(Date.now());
    } , 1000);
    return () => clearInterval(timer);
  }, []);

  // Filter & Search
  const [activeTab, setActiveTab] = useState<'all' | 'active' | 'exhausted'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingItem, setEditingItem] = useState<AIProvider | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form Fields
  const [formName, setFormName] = useState('');
  const [formProviderType, setFormProviderType] = useState<AIProviderType>('custom');
  const [formIcon, setFormIcon] = useState('🤖');
  const [formColor, setFormColor] = useState('blue');
  const [formWebsiteUrl, setFormWebsiteUrl] = useState('');
  const [formModelName, setFormModelName] = useState('');
  const [formWindowHours, setFormWindowHours] = useState(5);
  const [formLimit5h, setFormLimit5h] = useState(40);
  const [formUsed5h, setFormUsed5h] = useState(0);
  const [formStartCountdownNow, setFormStartCountdownNow] = useState(false);
  const [formLimitWeekly, setFormLimitWeekly] = useState(250);
  const [formUsedWeekly, setFormUsedWeekly] = useState(0);
  const [formResetWeeklyDay, setFormResetWeeklyDay] = useState(1);
  const [formNotes, setFormNotes] = useState('');
  const [formIsPinned, setFormIsPinned] = useState(0);

  // Filtered List
  const filteredList = useMemo(() => {
    return (aiProviders || []).filter((item) => {
      const is5hActive = item.reset_5h_at && new Date(item.reset_5h_at).getTime() > nowTime;
      const isExhausted = item.used_5h >= item.limit_5h;

      if (activeTab === 'active' && !is5hActive) return false;
      if (activeTab === 'exhausted' && !isExhausted) return false;

      if (searchQuery.trim()) {
        const term = searchQuery.toLowerCase();
        const matchName = item.name.toLowerCase().includes(term);
        const matchModel = (item.model_name || '').toLowerCase().includes(term);
        const matchNotes = (item.notes || '').toLowerCase().includes(term);
        if (!matchName && !matchModel && !matchNotes) return false;
      }

      return true;
    });
  }, [aiProviders, activeTab, searchQuery, nowTime]);

  // Open Create Modal
  const handleOpenCreate = (preset?: typeof PRESET_TEMPLATES[0]) => {
    setEditingItem(null);
    if (preset) {
      setFormName(preset.name);
      setFormProviderType(preset.type);
      setFormIcon(preset.icon);
      setFormColor(preset.color);
      setFormWebsiteUrl(preset.website_url);
      setFormModelName(preset.model_name);
      setFormWindowHours(preset.window_5h_hours);
      setFormLimit5h(preset.limit_5h);
      setFormUsed5h(0);
      setFormStartCountdownNow(false);
      setFormLimitWeekly(preset.limit_weekly);
      setFormUsedWeekly(0);
      setFormResetWeeklyDay(1);
      setFormNotes(preset.notes);
      setFormIsPinned(1);
    } else {
      setFormName('');
      setFormProviderType('custom');
      setFormIcon('🤖');
      setFormColor('blue');
      setFormWebsiteUrl('');
      setFormModelName('');
      setFormWindowHours(5);
      setFormLimit5h(40);
      setFormUsed5h(0);
      setFormStartCountdownNow(false);
      setFormLimitWeekly(250);
      setFormUsedWeekly(0);
      setFormResetWeeklyDay(1);
      setFormNotes('');
      setFormIsPinned(0);
    }
    setModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (item: AIProvider) => {
    setEditingItem(item);
    setFormName(item.name);
    setFormProviderType(item.provider_type);
    setFormIcon(item.icon || '🤖');
    setFormColor(item.color || 'blue');
    setFormWebsiteUrl(item.website_url || '');
    setFormModelName(item.model_name || '');
    setFormWindowHours(item.window_5h_hours || 5);
    setFormLimit5h(item.limit_5h || 40);
    setFormUsed5h(item.used_5h || 0);
    setFormStartCountdownNow(false);
    setFormLimitWeekly(item.limit_weekly || 250);
    setFormUsedWeekly(item.used_weekly || 0);
    setFormResetWeeklyDay(item.reset_weekly_day || 1);
    setFormNotes(item.notes || '');
    setFormIsPinned(item.is_pinned || 0);
    setModalOpen(true);
  };

  useEffect(() => {
    if (recordTarget?.page !== 'ai-console') return;
    const hit = aiProviders.find(item => item.id === recordTarget.id);
    if (hit) {
      setActiveTab('all');
      setSearchQuery('');
      handleOpenEdit(hit);
    } else {
      showToast('找不到这条记录', 'info');
    }
    consumeRecordTarget(recordTarget);
  }, [recordTarget, aiProviders, consumeRecordTarget, showToast]);

  // Apply Preset into current modal
  const handleApplyPreset = (preset: typeof PRESET_TEMPLATES[0]) => {
    setFormName(preset.name);
    setFormProviderType(preset.type);
    setFormIcon(preset.icon);
    setFormColor(preset.color);
    setFormWebsiteUrl(preset.website_url);
    setFormModelName(preset.model_name);
    setFormWindowHours(preset.window_5h_hours);
    setFormLimit5h(preset.limit_5h);
    setFormLimitWeekly(preset.limit_weekly);
    setFormNotes(preset.notes);
  };

  // Save Item
  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!formName.trim()) {
      showToast('请输入 AI 服务商名称', 'info');
      return;
    }

    const payload: any = {
      name: formName.trim(),
      provider_type: formProviderType,
      icon: formIcon.trim() || '🤖',
      color: formColor,
      website_url: formWebsiteUrl.trim(),
      model_name: formModelName.trim(),
      window_5h_hours: Number(formWindowHours) || 5,
      limit_5h: Number(formLimit5h) || 40,
      used_5h: Number(formUsed5h) || 0,
      limit_weekly: Number(formLimitWeekly) || 250,
      used_weekly: Number(formUsedWeekly) || 0,
      reset_weekly_day: Number(formResetWeeklyDay) || 1,
      notes: formNotes.trim(),
      is_pinned: formIsPinned,
    };

    if (formStartCountdownNow) {
      payload.reset_5h_at = new Date(Date.now() + (Number(formWindowHours) || 5) * 3600 * 1000).toISOString();
    }
    if (editingItem?.used_5h === payload.used_5h) delete payload.used_5h;
    if (editingItem?.used_weekly === payload.used_weekly) delete payload.used_weekly;

    setSaving(true);
    try {
      if (editingItem) {
        await window.electronAPI.ai.update(editingItem.id, payload);
        showToast('AI 服务商配置已更新');
      } else {
        await window.electronAPI.ai.create(payload);
        showToast('已添加 AI 服务商');
      }
      setModalOpen(false);
      await refreshAIProviders();
    } catch (err: any) {
      showToast(`保存失败: ${err.message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  // Delete
  const handleDeleteItem = async (id: string) => {
    try {
      await window.electronAPI.ai.delete(id);
      await refreshAIProviders();
      showToast('已删除 AI 服务商配置');
      setConfirmDeleteId(null);
    } catch (err: any) {
      showToast(`删除失败: ${err.message}`, 'error');
    }
  };

  // Pin Toggle
  const handleTogglePin = async (item: AIProvider) => {
    try {
      await window.electronAPI.ai.update(item.id, { is_pinned: item.is_pinned ? 0 : 1 });
      await refreshAIProviders();
      showToast(item.is_pinned ? '已取消置顶' : '已置顶');
    } catch (err: any) {
      showToast(`操作失败: ${err.message}`, 'error');
    }
  };

  // Record usage (+1 or +N)
  const handleRecordUsage = async (id: string, count: number = 1) => {
    try {
      await window.electronAPI.ai.recordUsage(id, count, true);
      await refreshAIProviders();
      showToast(`已记录使用 +${count} 次`);
    } catch (err: any) {
      showToast(`记录失败: ${err.message}`, 'error');
    }
  };

  // Reset 5h quota
  const handleReset5h = async (id: string) => {
    try {
      await window.electronAPI.ai.reset5h(id);
      await refreshAIProviders();
      showToast('5小时额度与倒计时已重置');
    } catch (err: any) {
      showToast(`重置失败: ${err.message}`, 'error');
    }
  };

  // Trigger 5h cooldown countdown (mark full or start now)
  const handleStart5hCountdown = async (id: string, customHours?: number, setFull: boolean = false) => {
    try {
      await window.electronAPI.ai.start5hCountdown(id, customHours, setFull);
      await refreshAIProviders();
      showToast(setFull ? '已标记满额并启动倒计时' : '倒计时已启动');
    } catch (err: any) {
      showToast(`启动倒计时失败: ${err.message}`, 'error');
    }
  };

  // Reset weekly quota
  const handleResetWeekly = async (id: string) => {
    try {
      await window.electronAPI.ai.resetWeekly(id);
      await refreshAIProviders();
      showToast('本周额度已重置清零');
    } catch (err: any) {
      showToast(`重置周额度失败: ${err.message}`, 'error');
    }
  };

  // Open official website
  const handleOpenWebsite = async (url: string) => {
    if (!url) return;
    try {
      await window.electronAPI.system.openExternal(url);
    } catch {
      window.open(url, '_blank');
    }
  };

  // Format 5h countdown
  const get5hCountdownDisplay = (resetAt: string | null) => {
    if (!resetAt) return null;
    const diffMs = new Date(resetAt).getTime() - nowTime;
    if (diffMs <= 0) return null;

    const totalSecs = Math.floor(diffMs / 1000);
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;

    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      formatted: `${pad(hours)}:${pad(mins)}:${pad(secs)}`,
      chineseFormatted: `${hours}小时${pad(mins)}分${pad(secs)}秒`,
      isUrgent: hours === 0 && mins < 30,
      diffMs,
    };
  };

  // Format weekly countdown
  const getWeeklyCountdownDisplay = (resetAt: string | null, resetDay: number = 1) => {
    if (!resetAt) return null;
    const diffMs = new Date(resetAt).getTime() - nowTime;
    if (diffMs <= 0) return '即将重置';

    const totalHours = Math.floor(diffMs / 3600000);
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;

    const dayNames = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    const targetDayName = dayNames[resetDay] || '周一';

    return {
      display: days > 0 ? `${days}天${hours}小时` : `${hours}小时`,
      targetDayName,
    };
  };

  return (
    <div className="page-container legacy-page space-y-4 ai-console-page">
      <header className="page-heading">
        <h2>AI 控制台</h2>
        <button type="button" onClick={() => handleOpenCreate()} className="button primary">
          <Plus size={17} />添加 AI 服务商
        </button>
      </header>

      {/* Quick Add Presets Row */}
      <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-700 font-semibold shrink-0">
          <Zap className="w-4 h-4 text-amber-500" />
          <span>快速配置主流服务商：</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {PRESET_TEMPLATES.map((tpl) => (
            <button
              key={tpl.type}
              onClick={() => handleOpenCreate(tpl)}
              className="px-3 py-1.5 bg-white hover:bg-slate-100 active:bg-slate-200 border border-slate-200/90 rounded-lg text-slate-700 font-medium transition-all flex items-center gap-1.5 shadow-2xs hover:border-slate-300"
            >
              <span>{tpl.icon}</span>
              <span>{tpl.name.split(' ')[0]}</span>
              <span className="text-[10px] text-slate-400 font-normal">({tpl.limit_5h}次/5h)</span>
            </button>
          ))}
        </div>
      </div>

      {/* Filters & Search */}
      <div className="surface p-3.5 flex flex-col sm:flex-row items-center justify-between gap-3">
        {/* Tabs */}
        <div className="flex items-center gap-1 text-xs">
          {[
            { id: 'all', label: '全部服务商', count: aiProviders.length },
            {
              id: 'active',
              label: '⏳ 倒计时进行中',
              count: aiProviders.filter((p) => p.reset_5h_at && new Date(p.reset_5h_at).getTime() > nowTime).length,
              highlight: true,
            },
            {
              id: 'exhausted',
              label: '⚠️ 额度已用尽',
              count: aiProviders.filter((p) => p.used_5h >= p.limit_5h).length,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${
                activeTab === tab.id
                  ? 'bg-indigo-50 text-indigo-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                  tab.highlight && tab.count > 0
                    ? 'bg-indigo-100 text-indigo-800'
                    : activeTab === tab.id
                    ? 'bg-indigo-200/60 text-indigo-900'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-64">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索服务商、模型或备注..."
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      </div>

      {/* Grid of AI Provider Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-4">
        {filteredList.length === 0 ? (
          <div className="col-span-full">
            <EmptyState
              icon={Bot}
              title="暂无 AI 服务商配置"
              description="点击上方“添加 AI 服务商”或点击快速配置模板（OpenAI / DeepSeek / Gemini / Claude），开始监控您的模型使用额度与倒计时！"
              actionText="添加 OpenAI 服务商"
              onAction={() => handleOpenCreate(PRESET_TEMPLATES[0])}
            />
          </div>
        ) : (
          filteredList.map((item) => {
            const colorTheme = COLOR_MAP[item.color] || COLOR_MAP.blue;
            const countdown5h = get5hCountdownDisplay(item.reset_5h_at);
            const weeklyCountdown = getWeeklyCountdownDisplay(item.reset_weekly_at, item.reset_weekly_day);

            const isExhausted5h = item.used_5h >= item.limit_5h;
            const percent5h = item.limit_5h > 0 ? Math.min(Math.round((item.used_5h / item.limit_5h) * 100), 100) : 0;
            const percentWeekly = item.limit_weekly > 0 ? Math.min(Math.round((item.used_weekly / item.limit_weekly) * 100), 100) : 0;

            return (
              <div
                key={item.id}
                className={`bg-white rounded-xl border p-5 shadow-sm flex flex-col justify-between transition-all hover:shadow-md ${
                  isExhausted5h
                    ? 'border-rose-300 ring-1 ring-rose-200 bg-rose-50/15'
                    : countdown5h
                    ? 'border-indigo-300 ring-1 ring-indigo-100'
                    : 'border-slate-200/80 hover:border-slate-300'
                }`}
              >
                <div>
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-slate-100 text-2xl flex items-center justify-center shrink-0 shadow-inner">
                        {item.icon}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="text-sm font-bold text-slate-800">{item.name}</h3>
                          {item.is_pinned === 1 && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 font-bold">
                              置顶
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-400">
                          <span className="font-medium text-slate-600 bg-slate-100 px-1.5 py-0.2 rounded text-[11px]">
                            {item.model_name || '默认模型'}
                          </span>
                          {item.website_url && (
                            <button
                              onClick={() => handleOpenWebsite(item.website_url)}
                              className="text-[11px] text-blue-600 hover:text-blue-700 flex items-center gap-0.5"
                              title="在默认浏览器中打开官网"
                            >
                              <span>官网入口</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Action icons */}
                    <div className="flex items-center gap-1 text-slate-400">
                      <button
                        title={item.is_pinned ? '取消置顶' : '置顶'}
                        onClick={() => handleTogglePin(item)}
                        className={`p-1.5 rounded hover:bg-slate-100 transition-colors ${item.is_pinned ? 'text-amber-500' : ''}`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        title="编辑配置"
                        onClick={() => handleOpenEdit(item)}
                        className="p-1.5 rounded hover:bg-slate-100 hover:text-blue-600 transition-colors"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        title="删除配置"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="p-1.5 rounded hover:bg-slate-100 hover:text-rose-600 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Section 1: 5-Hour Quota Box & Countdown */}
                  <div className="mt-4 bg-slate-50/80 border border-slate-200/70 rounded-xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                        <Clock className="w-4 h-4 text-indigo-600" />
                        <span>{item.window_5h_hours || 5}小时周期额度</span>
                      </div>

                      {/* 5h Status / Countdown Badge */}
                      {countdown5h ? (
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-indigo-500 animate-ping" />
                          <span className="font-mono text-xs font-bold text-indigo-700 bg-indigo-100/80 px-2 py-0.5 rounded-md border border-indigo-200">
                            ⏳ {countdown5h.formatted} 后恢复
                          </span>
                        </div>
                      ) : isExhausted5h ? (
                        <span className="text-[11px] font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded-md border border-rose-200">
                          ⚠️ 额度已用尽
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200/60">
                          🟢 额度可用
                        </span>
                      )}
                    </div>

                    {/* 5h Meter Bar */}
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-slate-500">
                          已用：<strong className="text-slate-800">{item.used_5h}</strong> / {item.limit_5h} 次
                        </span>
                        <span className="text-[11px] font-medium text-slate-500">
                          剩余 {Math.max(item.limit_5h - item.used_5h, 0)} 次 ({percent5h}%)
                        </span>
                      </div>
                      <div className="w-full bg-slate-200/80 h-2 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isExhausted5h
                              ? 'bg-rose-500'
                              : percent5h >= 80
                              ? 'bg-amber-500'
                              : 'bg-indigo-600'
                          }`}
                          style={{ width: `${percent5h}%` }}
                        />
                      </div>
                    </div>

                    {/* 5h Quick Actions */}
                    <div className="pt-2 border-t border-slate-200/50 flex items-center justify-between gap-1.5 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleRecordUsage(item.id, 1)}
                          className="px-2.5 py-1 text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg shadow-2xs transition-all active:scale-95 flex items-center gap-1"
                          title="记录 1 次提问消耗（若未在倒计时将自动起算）"
                        >
                          <Plus className="w-3 h-3 text-indigo-600" />
                          <span>+1 消耗</span>
                        </button>
                        <button
                          onClick={() => handleRecordUsage(item.id, 5)}
                          className="px-2 py-1 text-xs font-medium bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-lg shadow-2xs transition-all active:scale-95"
                          title="记录 5 次提问消耗"
                        >
                          +5
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {!countdown5h ? (
                          <button
                            onClick={() => handleStart5hCountdown(item.id, item.window_5h_hours, true)}
                            className="px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors flex items-center gap-1"
                            title="一键标记满额并从当前开始起算5小时倒计时"
                          >
                            <Play className="w-3 h-3" />
                            <span>设为满额&倒计时</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => handleReset5h(item.id)}
                            className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-800 bg-white border border-slate-200 rounded-lg transition-colors flex items-center gap-1"
                            title="提前恢复满额并清除倒计时"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>重置清零</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Weekly Quota Box */}
                  <div className="mt-3 bg-white border border-slate-200/80 rounded-xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 font-bold text-slate-700">
                        <Calendar className="w-3.5 h-3.5 text-blue-600" />
                        <span>每周额度监控</span>
                      </div>

                      {weeklyCountdown && typeof weeklyCountdown !== 'string' && (
                        <span className="text-[11px] text-slate-500">
                          {weeklyCountdown.targetDayName}重置 · 还有 <strong className="text-slate-700">{weeklyCountdown.display}</strong>
                        </span>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-slate-500">
                          本周已用：<strong className="text-slate-800">{item.used_weekly}</strong> / {item.limit_weekly} 次
                        </span>
                        <span className="text-[11px] text-slate-400">
                          剩余 {Math.max(item.limit_weekly - item.used_weekly, 0)} 次 ({percentWeekly}%)
                        </span>
                      </div>
                      <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-blue-600 h-full rounded-full transition-all duration-300"
                          style={{ width: `${percentWeekly}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Notes / Memos */}
                  {item.notes && (
                    <div className="mt-2.5 text-xs text-slate-500 bg-slate-50/70 p-2 rounded-lg border border-slate-100 leading-relaxed">
                      💡 {item.notes}
                    </div>
                  )}
                </div>

                {/* Footer status tip */}
                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                  <div className="flex items-center gap-1">
                    <span className="text-slate-500">重置周期:</span>
                    <span>每 {item.window_5h_hours || 5} 小时滚动 / 每周{['', '一', '二', '三', '四', '五', '六', '日'][item.reset_weekly_day || 1]}</span>
                  </div>

                  <button
                    onClick={() => handleResetWeekly(item.id)}
                    className="text-[11px] text-slate-400 hover:text-slate-600 flex items-center gap-0.5"
                    title="手动清零本周已用额度"
                  >
                    <span>重置周已用</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <Dialog title={editingItem ? '编辑 AI 服务商配置' : '添加 AI 服务商'} onClose={() => { if (!saving) setModalOpen(false); }} className="form-dialog">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <Bot className="w-5 h-5 text-indigo-600" />
                <span>{editingItem ? '编辑 AI 服务商配置' : '添加 AI 服务商与额度监控'}</span>
              </h3>
              <button
                onClick={() => { if (!saving) setModalOpen(false); }}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="p-6 overflow-y-auto space-y-4 flex-1">
              {/* Presets Button Row */}
              {!editingItem && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    从主流模板一键套用 (可继续自由修改)：
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {PRESET_TEMPLATES.map((p) => (
                      <button
                        type="button"
                        key={p.type}
                        onClick={() => handleApplyPreset(p)}
                        className={`p-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-all ${
                          formProviderType === p.type
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-bold ring-1 ring-indigo-200'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <span>{p.icon}</span>
                        <span>{p.name.split('/')[0].trim()}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Name & Model */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    服务商名称 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="例如：OpenAI / ChatGPT Plus"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">常用主推模型</label>
                  <input
                    type="text"
                    value={formModelName}
                    onChange={(e) => setFormModelName(e.target.value)}
                    placeholder="例如：o1 / GPT-4o / DeepSeek-R1"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              {/* Website URL */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  官网 / 对话控制台网址 (支持一键直达)
                </label>
                <input
                  type="url"
                  value={formWebsiteUrl}
                  onChange={(e) => setFormWebsiteUrl(e.target.value)}
                  placeholder="https://chatgpt.com 或 https://chat.deepseek.com"
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              {/* Icon & Theme Color */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">展示图标 (Emoji)</label>
                  <input
                    type="text"
                    value={formIcon}
                    onChange={(e) => setFormIcon(e.target.value)}
                    placeholder="🤖 / 🐋 / ✨ / 🧡"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">色彩标识</label>
                  <select
                    value={formColor}
                    onChange={(e) => setFormColor(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none"
                  >
                    <option value="emerald">翡翠绿 (OpenAI)</option>
                    <option value="blue">科技蓝 (DeepSeek)</option>
                    <option value="indigo">极光紫蓝 (Gemini)</option>
                    <option value="amber">暖琥珀 (Claude)</option>
                    <option value="purple">星空紫</option>
                    <option value="rose">朱砂红</option>
                  </select>
                </div>
              </div>

              {/* 5-Hour Limit Config */}
              <div className="bg-indigo-50/50 border border-indigo-200/70 rounded-xl p-3.5 space-y-3">
                <h4 className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-indigo-600" />
                  <span>5 小时（或自定义小时）额度设置</span>
                </h4>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">周期时长 (小时)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      max="72"
                      value={formWindowHours}
                      onChange={(e) => setFormWindowHours(Number(e.target.value))}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">周期额度上限 (次)</label>
                    <input
                      type="number"
                      min="1"
                      value={formLimit5h}
                      onChange={(e) => setFormLimit5h(Number(e.target.value))}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">当前已用 (次)</label>
                    <input
                      type="number"
                      min="0"
                      value={formUsed5h}
                      onChange={(e) => setFormUsed5h(Number(e.target.value))}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none"
                    />
                  </div>
                </div>

                {!editingItem && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="checkbox"
                      id="startCountdownNowCheck"
                      checked={formStartCountdownNow}
                      onChange={(e) => setFormStartCountdownNow(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500"
                    />
                    <label htmlFor="startCountdownNowCheck" className="text-xs text-slate-700 cursor-pointer">
                      立即从当前时刻启动 {formWindowHours} 小时倒计时
                    </label>
                  </div>
                )}
              </div>

              {/* Weekly Limit Config */}
              <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-3.5 space-y-3">
                <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-blue-600" />
                  <span>周额度监控设置</span>
                </h4>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">每周额度上限 (次)</label>
                    <input
                      type="number"
                      min="1"
                      value={formLimitWeekly}
                      onChange={(e) => setFormLimitWeekly(Number(e.target.value))}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">本周已用 (次)</label>
                    <input
                      type="number"
                      min="0"
                      value={formUsedWeekly}
                      onChange={(e) => setFormUsedWeekly(Number(e.target.value))}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">每周重置日</label>
                    <select
                      value={formResetWeeklyDay}
                      onChange={(e) => setFormResetWeeklyDay(Number(e.target.value))}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-800 focus:outline-none"
                    >
                      <option value="1">每周一 00:00</option>
                      <option value="2">每周二 00:00</option>
                      <option value="3">每周三 00:00</option>
                      <option value="4">每周四 00:00</option>
                      <option value="5">每周五 00:00</option>
                      <option value="6">每周六 00:00</option>
                      <option value="7">每周日 00:00</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  备忘说明与模型注意事项
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="例如：o1 模型每周配额限制；订阅计划每月 15 号续费..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none resize-none"
                />
              </div>

              {/* Pin Checkbox */}
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="pinCheck"
                  checked={formIsPinned === 1}
                  onChange={(e) => setFormIsPinned(e.target.checked ? 1 : 0)}
                  className="rounded text-indigo-600 focus:ring-indigo-500"
                />
                <label htmlFor="pinCheck" className="text-xs text-slate-700 cursor-pointer">
                  在控制台置顶展示该服务商
                </label>
              </div>

              {/* Form Buttons */}
              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { if (!saving) setModalOpen(false); }}
                  className="px-4 py-2 text-xs text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm"
                >
                  {saving ? '保存中…' : '保存配置'}
                </button>
              </div>
            </form>
        </Dialog>
      )}

      {/* Delete confirm */}
      <ConfirmModal
        isOpen={Boolean(confirmDeleteId)}
        title="删除 AI 服务商配置"
        message="确定要删除该服务商的额度监控配置吗？"
        isDanger={true}
        confirmText="删除"
        onConfirm={async () => { if (confirmDeleteId) await handleDeleteItem(confirmDeleteId); }}
        onCancel={() => setConfirmDeleteId(null)}
      />
    </div>
  );
};
