import { useClock } from '../lib/useClock';
import {quotaSummary} from '../lib/quota';
import { Picker } from '../components/common/Picker';
import { Checkbox } from '../components/common/Checkbox';
import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { useWorkbench } from '../contexts/WorkbenchContext';
import { AIProvider, AIProviderType } from '../types';
import { aiProviderNames } from '../../core/ai-providers';
import openAILogo from '../assets/providers/openai.png';
import deepSeekLogo from '../assets/providers/deepseek.svg';
import geminiLogo from '../assets/providers/gemini.png';
import claudeLogo from '../assets/providers/claude.png';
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

const brandLogos = new Map<AIProviderType, string>([
  ['openai', openAILogo], ['deepseek', deepSeekLogo], ['gemini', geminiLogo], ['claude', claudeLogo],
]);

// Hide the model descriptions shipped with older demos and templates while retaining personal notes.
const oldModelNotes = new Map<AIProviderType, readonly string[]>([
  ['openai', ['o1 系列模型包含周额度窗口；GPT-4o 具备 3~5 小时滚动重置机制。', 'o1 模型按周额度计算；GPT-4o 具备 3~5 小时滚动重置机制。']],
  ['deepseek', ['国产高智大模型，支持 R1 深度思考长链条推理。高峰期提供动态额度保护。', '国产高智大模型，支持 R1 深度思考推理。高峰期提供动态额度保护。']],
  ['gemini', ['超长上下文窗口，支持原生多模态视频、音频与代码理解。']],
  ['claude', ['高质量长代码生成与严谨文字逻辑，每 5 小时滚动重置提问配额。']],
]);

function ProviderMark({ type, fallback, compact }: { type: AIProviderType; fallback?: string; compact?: boolean }) {
  const logo = brandLogos.get(type);
  return (
    <span className="ai-provider-mark" data-brand={logo ? type : undefined} data-compact={compact || undefined} aria-hidden="true">
      {logo ? <img src={logo} alt="" width={24} height={24} /> : fallback || <Bot size={21} />}
    </span>
  );
}

// Preset Templates
const PRESET_TEMPLATES = [
  {
    type: 'openai',
    name: aiProviderNames.openai,
    color: 'emerald',
    website_url: 'https://chatgpt.com',
    model_name: 'o1 / o3-mini / GPT-4o',
    window_5h_hours: 5,
    limit_5h: 40,
    limit_weekly: 250,
  },
  {
    type: 'deepseek',
    name: aiProviderNames.deepseek,
    color: 'blue',
    website_url: 'https://chat.deepseek.com',
    model_name: 'DeepSeek-R1 (推理) / V3',
    window_5h_hours: 5,
    limit_5h: 30,
    limit_weekly: 200,
  },
  {
    type: 'gemini',
    name: aiProviderNames.gemini,
    color: 'indigo',
    website_url: 'https://gemini.google.com',
    model_name: 'Gemini 2.0 Flash / 1.5 Pro',
    window_5h_hours: 5,
    limit_5h: 50,
    limit_weekly: 350,
  },
  {
    type: 'claude',
    name: aiProviderNames.claude,
    color: 'amber',
    website_url: 'https://claude.ai',
    model_name: 'Claude 3.5 Sonnet',
    window_5h_hours: 5,
    limit_5h: 45,
    limit_weekly: 300,
  },
] as const;

const COLOR_MAP: Record<string, { bg: string; border: string; text: string; ring: string; badge: string; bar: string }> = {
  emerald: {
    bg: 'bg-success-soft',
    border: 'border-success-line',
    text: 'text-success-ink',
    ring: 'focus:ring-success-line',
    badge: 'bg-success-soft text-success-ink border-success-line',
    bar: 'bg-success-solid',
  },
  blue: {
    bg: 'bg-action-soft',
    border: 'border-action-line',
    text: 'text-action-ink',
    ring: 'focus:ring-action-line',
    badge: 'bg-action-soft text-action-ink border-action-line',
    bar: 'bg-action-solid',
  },
  indigo: {
    bg: 'bg-violet-soft',
    border: 'border-violet-line',
    text: 'text-violet-ink',
    ring: 'focus:ring-violet-line',
    badge: 'bg-violet-soft text-violet-ink border-violet-line',
    bar: 'bg-violet-solid',
  },
  amber: {
    bg: 'bg-warning-soft',
    border: 'border-warning-line',
    text: 'text-warning-ink',
    ring: 'focus:ring-warning-line',
    badge: 'bg-warning-soft text-warning-ink border-warning-line',
    bar: 'bg-warning-solid',
  },
  purple: {
    bg: 'bg-violet-soft',
    border: 'border-violet-line',
    text: 'text-violet-ink',
    ring: 'focus:ring-violet-line',
    badge: 'bg-violet-soft text-violet-ink border-violet-line',
    bar: 'bg-violet-solid',
  },
  rose: {
    bg: 'bg-danger-soft',
    border: 'border-danger-line',
    text: 'text-danger-ink',
    ring: 'focus:ring-danger-line',
    badge: 'bg-danger-soft text-danger-ink border-danger-line',
    bar: 'bg-danger-solid',
  },
};

const CountdownTime = createContext(0);
function CountdownClock({ interval, children }: { interval: number; children: React.ReactNode }) {
  const now = useClock(interval);
  return <CountdownTime.Provider value={now}>{children}</CountdownTime.Provider>;
}

function Countdown({ until, weekly = false }: { until: string; weekly?: boolean }) {
  const seconds = Math.max(0, Math.ceil((Date.parse(until) - useContext(CountdownTime)) / 1000));
  const hours = Math.floor(seconds / 3600);
  if (weekly) return <>{hours >= 24 ? `${Math.floor(hours / 24)}天${hours % 24}小时` : hours ? `${hours}小时` : seconds ? '少于1小时' : '即将重置'}</>;
  return <>{[hours, Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':')}</>;
}

const hasExhaustedQuota = (item: AIProvider) => item.used_5h >= item.limit_5h || item.used_weekly >= item.limit_weekly;
export const AIConsolePage: React.FC = () => {
  const { aiProviders, refreshAIProviders, showToast, recordTarget, consumeRecordTarget } = useWorkbench();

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
    const term = searchQuery.trim().toLowerCase();
    return aiProviders.filter((item) => {
      const is5hActive = !!item.reset_5h_at;

      if (activeTab === 'active' && !is5hActive) return false;
      if (activeTab === 'exhausted' && !hasExhaustedQuota(item)) return false;

      if (term) {
        const matchName = item.name.toLowerCase().includes(term);
        const matchModel = (item.model_name || '').toLowerCase().includes(term);
        const matchNotes = (item.notes || '').toLowerCase().includes(term);
        if (!matchName && !matchModel && !matchNotes) return false;
      }

      return true;
    });
  }, [aiProviders, activeTab, searchQuery]);

  // Open Create Modal
  const handleOpenCreate = (preset?: (typeof PRESET_TEMPLATES)[number]) => {
    setEditingItem(null);
    if (preset) {
      setFormName(preset.name);
      setFormProviderType(preset.type);
      setFormIcon('');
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
      setFormNotes('');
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
    setFormLimit5h(item.limit_5h);
    setFormUsed5h(item.used_5h || 0);
    setFormStartCountdownNow(false);
    setFormLimitWeekly(item.limit_weekly);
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
  const handleApplyPreset = (preset: (typeof PRESET_TEMPLATES)[number]) => {
    setFormName(preset.name);
    setFormProviderType(preset.type);
    setFormIcon('');
    setFormColor(preset.color);
    setFormWebsiteUrl(preset.website_url);
    setFormModelName(preset.model_name);
    setFormWindowHours(preset.window_5h_hours);
    setFormLimit5h(preset.limit_5h);
    setFormLimitWeekly(preset.limit_weekly);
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
      limit_5h: formLimit5h,
      used_5h: Number(formUsed5h) || 0,
      limit_weekly: formLimitWeekly,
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
    } catch (error) {
      showToast(`无法打开网址：${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  };

  const activeCount = aiProviders.filter(p => p.reset_5h_at).length;
  const interval = filteredList.some(p => p.reset_5h_at) ? 1000 : filteredList.some(p => p.reset_weekly_at) ? 60_000 : 0;
  return (
    <CountdownClock interval={interval}>
    <div className="page-container legacy-page space-y-4 ai-console-page">
      <header className="page-heading">
        <h2>AI 控制台</h2>
        <button type="button" onClick={() => handleOpenCreate()} className="button primary">
          <Plus size={17} />添加 AI 服务商
        </button>
      </header>

      {/* Quick Add Presets Row */}
      <div className="bg-wash border border-stroke rounded-xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-ink font-semibold shrink-0">
          <Zap className="w-4 h-4 text-warning-ink" />
          <span>快速配置主流服务商：</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {PRESET_TEMPLATES.map((tpl) => (
            <button
              key={tpl.type}
              onClick={() => handleOpenCreate(tpl)}
              className="px-3 py-1.5 bg-pane hover:bg-wash active:bg-raised border border-stroke rounded-lg text-ink font-medium transition-colors flex items-center gap-1.5 shadow-2xs hover:border-stroke"
            >
              <ProviderMark type={tpl.type} compact />
              <span>{tpl.name.split(' ')[0]}</span>
              <span className="text-xs text-secondary font-normal">({tpl.limit_5h}次/5h)</span>
            </button>
          ))}
        </div>
      </div>

      {/* Filters & Search */}
      <div className="surface p-3.5 flex flex-col sm:flex-row items-center justify-between gap-3">
        {/* Tabs */}
        <div data-tabs className="flex items-center gap-1 text-xs">
          {[
            { id: 'all', label: '全部服务商', count: aiProviders.length },
            {
              id: 'active',
              label: '⏳ 倒计时进行中',
              count: activeCount,
              highlight: true,
            },
            {
              id: 'exhausted',
              label: '⚠️ 额度已用尽',
              count: aiProviders.filter(hasExhaustedQuota).length,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              aria-pressed={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${
                activeTab === tab.id
                  ? 'bg-violet-soft text-violet-ink font-semibold'
                  : 'text-secondary hover:bg-wash'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-xs px-1.5 py-0.2 rounded-full font-bold ${
                  tab.highlight && tab.count > 0
                    ? 'bg-violet-soft text-violet-ink'
                    : activeTab === tab.id
                    ? 'bg-violet-soft text-violet-ink'
                    : 'bg-wash text-secondary'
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
            className="w-full bg-wash border border-stroke rounded-lg px-3 py-1.5 text-xs text-ink placeholder-secondary focus:outline-none focus:ring-2 focus:ring-violet-line"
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
            const countdown5h = item.reset_5h_at;

            const isExhausted5h = item.used_5h >= item.limit_5h;
            const hourly = quotaSummary(item.used_5h,item.limit_5h);
            const weekly = quotaSummary(item.used_weekly,item.limit_weekly);
            const percent5h = hourly.usedPercent, percentWeekly = weekly.usedPercent;
            const note = item.notes?.trim();
            const showNote = note && !oldModelNotes.get(item.provider_type)?.includes(note);

            return (
              <div
                key={item.id}
                data-provider-card={item.id}
                className={`bg-pane rounded-xl border p-5 shadow-sm flex flex-col justify-between transition-colors hover:shadow-md ${
                  isExhausted5h
                    ? 'border-danger-line ring-1 ring-danger-line bg-danger-soft'
                    : countdown5h
                    ? 'border-violet-line ring-1 ring-violet-line'
                    : 'border-stroke hover:border-stroke'
                }`}
              >
                <div>
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <ProviderMark type={item.provider_type} fallback={item.icon} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="ai-provider-name text-sm font-bold text-ink">{item.name}</h3>
                          {item.is_pinned === 1 && (
                            <span className="text-xs px-1.5 py-0.2 rounded bg-warning-soft text-warning-ink font-bold">
                              置顶
                            </span>
                          )}
                        </div>

                        {item.website_url && (
                          <button type="button" onClick={() => handleOpenWebsite(item.website_url)}
                            className="mt-0.5 flex items-center gap-0.5 text-xs text-action-ink" title="在默认浏览器中打开官网">
                            <span>官网入口</span>
                            <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Action icons */}
                    <div className="flex shrink-0 items-center gap-1 text-secondary">
                      <button
                        title={item.is_pinned ? '取消置顶' : '置顶'}
                        onClick={() => handleTogglePin(item)}
                        className={`p-1.5 rounded hover:bg-wash transition-colors ${item.is_pinned ? 'text-warning-ink' : ''}`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        title="编辑配置"
                        onClick={() => handleOpenEdit(item)}
                        className="p-1.5 rounded hover:bg-wash hover:text-action-ink transition-colors"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        title="删除配置"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="p-1.5 rounded hover:bg-wash hover:text-danger-ink transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Section 1: 5-Hour Quota Box & Countdown */}
                  <div className="mt-4 bg-wash border border-stroke rounded-xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                        <Clock className="w-4 h-4 text-violet-ink" />
                        <span>{item.window_5h_hours || 5}小时周期额度</span>
                      </div>

                      {/* 5h Status / Countdown Badge */}
                      {countdown5h ? (
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-violet-solid" />
                          <span className="font-mono text-xs font-bold text-violet-ink bg-violet-soft px-2 py-0.5 rounded-md border border-violet-line">
                            ⏳ <Countdown until={countdown5h} /> 后恢复
                          </span>
                        </div>
                      ) : isExhausted5h ? (
                        <span className="text-xs font-bold text-danger-ink bg-danger-soft px-2 py-0.5 rounded-md border border-danger-line">
                          ⚠️ 额度已用尽
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-success-ink bg-success-soft px-2 py-0.5 rounded-md border border-success-line">
                          🟢 额度可用
                        </span>
                      )}
                    </div>

                    {/* 5h Meter Bar */}
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-secondary">
                          已用：<strong className="text-ink">{item.used_5h}</strong> / {item.limit_5h} 次
                        </span>
                        <span className="text-xs font-medium text-secondary">
                          剩余 {hourly.remaining} 次 ({hourly.remainingPercent}%)
                        </span>
                      </div>
                      <div className="w-full bg-raised h-2 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-transform duration-300 ${
                            isExhausted5h
                              ? 'bg-danger-solid'
                              : percent5h >= 80
                              ? 'bg-warning-solid'
                              : 'bg-violet-solid'
                          }`}
                          style={{ transform: `scaleX(${percent5h/100})`, transformOrigin: 'left' }}
                        />
                      </div>
                    </div>

                    {/* 5h Quick Actions */}
                    <div className="pt-2 border-t border-stroke flex items-center justify-between gap-1.5 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleRecordUsage(item.id, 1)}
                          className="px-2.5 py-1 text-xs font-semibold bg-pane hover:bg-wash text-ink border border-stroke rounded-lg shadow-2xs transition-colors active:scale-95 flex items-center gap-1"
                          title="记录 1 次提问消耗（若未在倒计时将自动起算）"
                        >
                          <Plus className="w-3 h-3 text-violet-ink" />
                          <span>+1 消耗</span>
                        </button>
                        <button
                          onClick={() => handleRecordUsage(item.id, 5)}
                          className="px-2 py-1 text-xs font-medium bg-pane hover:bg-wash text-secondary border border-stroke rounded-lg shadow-2xs transition-colors active:scale-95"
                          title="记录 5 次提问消耗"
                        >
                          +5
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {!countdown5h ? (
                          <button
                            onClick={() => handleStart5hCountdown(item.id, item.window_5h_hours, true)}
                            className="px-2.5 py-1 text-xs font-medium text-warning-ink bg-warning-soft hover:bg-warning-soft border border-warning-line rounded-lg transition-colors flex items-center gap-1"
                            title={`标记周期额度已用尽，并开始 ${item.window_5h_hours} 小时倒计时`}
                          >
                            <Play className="w-3 h-3" />
                            <span>设为满额&倒计时</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => handleReset5h(item.id)}
                            className="px-2 py-1 text-xs font-medium text-secondary hover:text-ink bg-pane border border-stroke rounded-lg transition-colors flex items-center gap-1"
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
                  <div className="mt-3 bg-pane border border-stroke rounded-xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 font-bold text-ink">
                        <Calendar className="w-3.5 h-3.5 text-action-ink" />
                        <span>每周额度监控</span>
                      </div>

                      {item.reset_weekly_at && (
                        <span className="text-xs text-secondary">
                          {'周' + '一二三四五六日'[item.reset_weekly_day - 1]}重置 · 还有 <strong className="text-ink"><Countdown until={item.reset_weekly_at} weekly /></strong>
                        </span>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-secondary">
                          本周已用：<strong className="text-ink">{item.used_weekly}</strong> / {item.limit_weekly} 次
                        </span>
                        <span className="text-xs text-secondary">
                          剩余 {weekly.remaining} 次 ({weekly.remainingPercent}%)
                        </span>
                      </div>
                      <div className="w-full bg-wash h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-action-solid h-full rounded-full transition-transform duration-300"
                          style={{ transform: `scaleX(${percentWeekly/100})`, transformOrigin: 'left' }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Notes / Memos */}
                  {showNote && (
                    <p className="mt-2.5 rounded-lg border border-rule bg-wash p-2 text-xs leading-relaxed text-secondary">
                      {note}
                    </p>
                  )}
                </div>

                {/* Footer status tip */}
                <div className="mt-3 pt-2.5 border-t border-rule flex items-center justify-between text-xs text-secondary">
                  <div className="flex items-center gap-1">
                    <span className="text-secondary">重置周期:</span>
                    <span>每 {item.window_5h_hours || 5} 小时滚动 / 每周{['', '一', '二', '三', '四', '五', '六', '日'][item.reset_weekly_day || 1]}</span>
                  </div>

                  <button
                    onClick={() => handleResetWeekly(item.id)}
                    className="text-xs text-secondary hover:text-secondary flex items-center gap-0.5"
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
            <div className="px-6 py-4 border-b border-rule flex items-center justify-between bg-wash">
              <h3 className="text-base font-bold text-ink flex items-center gap-2">
                <Bot className="w-5 h-5 text-violet-ink" />
                <span>{editingItem ? '编辑 AI 服务商配置' : '添加 AI 服务商与额度监控'}</span>
              </h3>
              <button
                onClick={() => { if (!saving) setModalOpen(false); }}
                aria-label="关闭服务商编辑器"
                className="p-1 text-secondary hover:text-secondary rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="p-6 overflow-y-auto space-y-4 flex-1">
              {/* Presets Button Row */}
              {!editingItem && (
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1.5">
                    从主流模板一键套用 (可继续自由修改)：
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {PRESET_TEMPLATES.map((p) => (
                      <button
                        type="button"
                        key={p.type}
                        onClick={() => handleApplyPreset(p)}
                        className={`p-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                          formProviderType === p.type
                            ? 'bg-violet-soft border-violet-line text-violet-ink font-bold ring-1 ring-violet-line'
                            : 'bg-wash border-stroke text-secondary hover:bg-wash'
                        }`}
                      >
                        <ProviderMark type={p.type} compact />
                        <span>{p.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Name & Model */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="provider-name" className="block text-xs font-semibold text-ink mb-1">
                    服务商名称 <span className="text-danger-ink">*</span>
                  </label>
                  <input id="provider-name"
                    type="text"
                    required
                    value={formName}
                    data-initial-focus
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="例如：OpenAI"
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-violet-line"
                  />
                </div>

                <div>
                  <label htmlFor="provider-model" className="block text-xs font-semibold text-ink mb-1">常用主推模型</label>
                  <input id="provider-model"
                    type="text"
                    value={formModelName}
                    onChange={(e) => setFormModelName(e.target.value)}
                    placeholder="例如：o1 / GPT-4o / DeepSeek-R1"
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-violet-line"
                  />
                </div>
              </div>

              {/* Website URL */}
              <div>
                <label htmlFor="provider-site" className="block text-xs font-semibold text-ink mb-1">
                  官网 / 对话控制台网址 (支持一键直达)
                </label>
                <input id="provider-site"
                  type="url"
                  value={formWebsiteUrl}
                  onChange={(e) => setFormWebsiteUrl(e.target.value)}
                  placeholder="https://chatgpt.com 或 https://chat.deepseek.com"
                  className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-violet-line"
                />
              </div>

              {/* Icon & Theme Color */}
              <div className="grid grid-cols-2 gap-3">
                {formProviderType === 'custom' ? (
                  <div>
                    <label htmlFor="provider-icon" className="block text-xs font-semibold text-ink mb-1">展示图标 (Emoji)</label>
                    <input id="provider-icon" type="text" value={formIcon} onChange={e => setFormIcon(e.target.value)}
                      placeholder="例如：🤖"
                      className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-violet-line" />
                  </div>
                ) : (
                  <div>
                    <span className="block text-xs font-semibold text-ink mb-1">品牌标识</span>
                    <span className="flex min-h-9 items-center gap-2 text-xs text-secondary">
                      <ProviderMark type={formProviderType} compact />{aiProviderNames[formProviderType]}
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">色彩标识</label>
                  <Picker aria-label="标识颜色"
                    value={formColor}
                    onValueChange={value => setFormColor(value)}
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none"
                  >
                    <option value="emerald">翡翠绿 (OpenAI)</option>
                    <option value="blue">科技蓝 (DeepSeek)</option>
                    <option value="indigo">极光紫蓝 (Gemini)</option>
                    <option value="amber">暖琥珀 (Claude)</option>
                    <option value="purple">星空紫</option>
                    <option value="rose">朱砂红</option>
                  </Picker>
                </div>
              </div>

              {/* 5-Hour Limit Config */}
              <div className="bg-violet-soft border border-violet-line rounded-xl p-3.5 space-y-3">
                <h4 className="text-xs font-bold text-violet-ink flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-violet-ink" />
                  <span>5 小时（或自定义小时）额度设置</span>
                </h4>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="provider-window" className="block text-xs font-medium text-secondary mb-1">周期时长 (小时)</label>
                    <input id="provider-window"
                      type="number"
                      step="0.5"
                      min="1"
                      max="72"
                      value={formWindowHours}
                      onChange={(e) => setFormWindowHours(Number(e.target.value))}
                      className="w-full bg-pane border border-stroke rounded-lg px-2.5 py-1.5 text-xs text-ink focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="provider-window-limit" className="block text-xs font-medium text-secondary mb-1">周期额度上限 (次)</label>
                    <input id="provider-window-limit"
                      type="number"
                      min="0"
                      value={formLimit5h}
                      onChange={(e) => setFormLimit5h(Number(e.target.value))}
                      className="w-full bg-pane border border-stroke rounded-lg px-2.5 py-1.5 text-xs text-ink focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="provider-window-used" className="block text-xs font-medium text-secondary mb-1">当前已用 (次)</label>
                    <input id="provider-window-used"
                      type="number"
                      min="0"
                      value={formUsed5h}
                      onChange={(e) => setFormUsed5h(Number(e.target.value))}
                      className="w-full bg-pane border border-stroke rounded-lg px-2.5 py-1.5 text-xs text-ink focus:outline-none"
                    />
                  </div>
                </div>

                {!editingItem && (
                  <div className="flex items-center gap-2 pt-1">
                    <Checkbox
                      id="startCountdownNowCheck"
                      checked={formStartCountdownNow}
                      onChange={(e) => setFormStartCountdownNow(e.target.checked)}
                      className="rounded text-violet-ink focus:ring-violet-line"
                    />
                    <label htmlFor="startCountdownNowCheck" className="text-xs text-ink cursor-pointer">
                      立即从当前时刻启动 {formWindowHours} 小时倒计时
                    </label>
                  </div>
                )}
              </div>

              {/* Weekly Limit Config */}
              <div className="bg-wash border border-stroke rounded-xl p-3.5 space-y-3">
                <h4 className="text-xs font-bold text-ink flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-action-ink" />
                  <span>周额度监控设置</span>
                </h4>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="provider-week-limit" className="block text-xs font-medium text-secondary mb-1">每周额度上限 (次)</label>
                    <input id="provider-week-limit"
                      type="number"
                      min="0"
                      value={formLimitWeekly}
                      onChange={(e) => setFormLimitWeekly(Number(e.target.value))}
                      className="w-full bg-pane border border-stroke rounded-lg px-2.5 py-1.5 text-xs text-ink focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="provider-week-used" className="block text-xs font-medium text-secondary mb-1">本周已用 (次)</label>
                    <input id="provider-week-used"
                      type="number"
                      min="0"
                      value={formUsedWeekly}
                      onChange={(e) => setFormUsedWeekly(Number(e.target.value))}
                      className="w-full bg-pane border border-stroke rounded-lg px-2.5 py-1.5 text-xs text-ink focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-secondary mb-1">每周重置日</label>
                    <Picker aria-label="每周重置日"
                      value={formResetWeeklyDay}
                      onValueChange={value => setFormResetWeeklyDay(Number(value))}
                      className="w-full bg-pane border border-stroke rounded-lg px-2 py-1.5 text-xs text-ink focus:outline-none"
                    >
                      <option value="1">每周一 00:00</option>
                      <option value="2">每周二 00:00</option>
                      <option value="3">每周三 00:00</option>
                      <option value="4">每周四 00:00</option>
                      <option value="5">每周五 00:00</option>
                      <option value="6">每周六 00:00</option>
                      <option value="7">每周日 00:00</option>
                    </Picker>
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div>
                <label htmlFor="provider-notes" className="block text-xs font-semibold text-ink mb-1">
                  备忘说明与模型注意事项
                </label>
                <textarea id="provider-notes"
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="例如：o1 模型每周配额限制；订阅计划每月 15 号续费..."
                  className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none resize-none"
                />
              </div>

              {/* Pin Checkbox */}
              <div className="flex items-center gap-2">
                <Checkbox
                  id="pinCheck"
                  checked={formIsPinned === 1}
                  onChange={(e) => setFormIsPinned(e.target.checked ? 1 : 0)}
                  className="rounded text-violet-ink focus:ring-violet-line"
                />
                <label htmlFor="pinCheck" className="text-xs text-ink cursor-pointer">
                  在控制台置顶展示该服务商
                </label>
              </div>

              {/* Form Buttons */}
              <div className="pt-3 border-t border-rule flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { if (!saving) setModalOpen(false); }}
                  className="px-4 py-2 text-xs text-secondary bg-wash hover:bg-raised rounded-lg"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-semibold text-onsolid bg-violet-solid hover:bg-violet-solid rounded-lg shadow-sm"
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
    </CountdownClock>
  );
};
