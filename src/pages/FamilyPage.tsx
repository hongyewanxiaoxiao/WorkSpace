import { Picker, SuggestInput } from '../components/common/Picker';
import { Checkbox } from '../components/common/Checkbox';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useWorkbench } from '../contexts/WorkbenchContext';
import { FamilyMember } from '../types';
import {
  Heart,
  Plus,
  Gift,
  Bell,
  Sparkles,
  Trash2,
  Edit2,
  X,
  AlertCircle,
  Search,
} from 'lucide-react';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Dialog } from '../components/common/Dialog';
import { EmptyState } from '../components/common/EmptyState';
import { LUNAR_MONTHS, LUNAR_DAYS, previewConversion } from '../lib/lunar';
import { nextOccurrence } from '../../core/lib/lunar';

const upcoming = (item: FamilyMember) => item.days_remaining !== undefined && item.days_remaining >= 0 && item.days_remaining <= 14;
const daysLabel = (days: number) => days < 0 ? `已过 ${-days} 天` : days ? `还有 ${days} 天` : '今天';
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export const FamilyPage: React.FC = () => {
  const { settings, familyMembers, refreshFamily, showToast, recordTarget, consumeRecordTarget } = useWorkbench();

  // Filter
  const [filterType, setFilterType] = useState<'all' | 'upcoming' | 'lunar' | 'solar' | 'birthday' | 'anniversary'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [editingItem, setEditingItem] = useState<FamilyMember | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form Fields - Default calendar_type to 'lunar' for Chinese users
  const [formName, setFormName] = useState('');
  const [formRelationship, setFormRelationship] = useState('家人');
  const [formIsAnniversary, setFormIsAnniversary] = useState(0); // 0 = 生日, 1 = 纪念日
  const [formCalendarType, setFormCalendarType] = useState<'lunar' | 'solar'>('lunar');
  const [formMonth, setFormMonth] = useState(8);
  const [formDay, setFormDay] = useState(15);
  const maxDay = formCalendarType === 'lunar' ? 30 : new Date(2000, formMonth, 0).getDate();
  const day = Math.min(formDay, maxDay);
  const [formBirthYear, setFormBirthYear] = useState<string>(''); // string for easy empty check
  const [formIsLeapMonth, setFormIsLeapMonth] = useState(0);
  const [formRepeatYearly, setFormRepeatYearly] = useState(1);
  const [inheritReminders, setInheritReminders] = useState(true);
  const defaultDays = settings?.notify_lead_days ?? [7,3,1,0];
  const [formRemindDays, setFormRemindDays] = useState<number[]>([7, 1, 0]);
  const [formNotes, setFormNotes] = useState('');
  // A historical one-time record can carry its occurrence year in created_at without a known birth year.
  const legacyYear = useMemo(() => editingItem?.repeat_yearly === 0 && !editingItem.birth_year
    ? nextOccurrence({ ...editingItem, calendar_type: formCalendarType }, new Date()).year : null, [editingItem, formCalendarType]);

  // Relationships presets
  const relationshipPresets = ['母亲', '父亲', '伴侣', '孩子', '祖父', '祖母', '兄弟姐妹', '好友', '重要伙伴', '其他'];

  const tabCounts = useMemo(() => {
    const counts = { all: familyMembers.length, upcoming: 0, lunar: 0, birthday: 0, anniversary: 0, solar: 0 };
    for (const f of familyMembers) {
      if (upcoming(f)) counts.upcoming++;
      if (f.calendar_type === 'lunar') counts.lunar++;
      else counts.solar++;
      if (f.is_anniversary) counts.anniversary++;
      else counts.birthday++;
    }
    return counts;
  }, [familyMembers]);

  // Filter items
  const filteredList = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return familyMembers.filter((item) => {
      if (filterType === 'upcoming') {
        if (!upcoming(item)) return false;
      } else if (filterType === 'lunar') {
        if (item.calendar_type !== 'lunar') return false;
      } else if (filterType === 'solar') {
        if (item.calendar_type !== 'solar') return false;
      } else if (filterType === 'birthday') {
        if (item.is_anniversary) return false;
      } else if (filterType === 'anniversary') {
        if (!item.is_anniversary) return false;
      }

      if (term) {
        const matchName = item.name.toLowerCase().includes(term);
        const matchRel = item.relationship.toLowerCase().includes(term);
        const matchNotes = (item.notes || '').toLowerCase().includes(term);
        const matchShengXiao = (item.shengxiao || '').toLowerCase().includes(term);
        const matchLunar = (item.next_lunar_date || '').toLowerCase().includes(term);
        if (!matchName && !matchRel && !matchNotes && !matchShengXiao && !matchLunar) return false;
      }

      return true;
    });
  }, [familyMembers, filterType, searchQuery]);

  // Open Create Modal - Default to Lunar Calendar
  const handleOpenCreate = () => {
    setEditingItem(null);
    setFormName('');
    setFormRelationship('家人');
    setFormIsAnniversary(0);
    setFormCalendarType('lunar');
    setFormMonth(8);
    setFormDay(15);
    setFormBirthYear('');
    setFormIsLeapMonth(0);
    setFormRepeatYearly(1);
    setInheritReminders(true);
    setFormRemindDays(defaultDays);
    setFormNotes('');
    setModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (item: FamilyMember) => {
    setEditingItem(item);
    setFormName(item.name);
    setFormRelationship(item.relationship);
    setFormIsAnniversary(item.is_anniversary);
    setFormCalendarType(item.calendar_type || 'lunar');
    setFormMonth(item.month);
    setFormDay(item.day);
    setFormBirthYear(item.birth_year ? String(item.birth_year) : '');
    setFormIsLeapMonth(item.is_leap_month);
    setFormRepeatYearly(item.repeat_yearly);
    setInheritReminders(item.remind_days === null);
    setFormRemindDays(item.remind_days ?? defaultDays);
    setFormNotes(item.notes || '');
    setModalOpen(true);
  };

  useEffect(() => {
    if (recordTarget?.page !== 'family') return;
    const hit = familyMembers.find(item => item.id === recordTarget.id);
    if (hit) {
      setFilterType('all');
      setSearchQuery('');
      handleOpenEdit(hit);
    } else {
      showToast('找不到这条记录', 'info');
    }
    consumeRecordTarget(recordTarget);
  }, [recordTarget, familyMembers, consumeRecordTarget, showToast]);

  // Live conversion preview calculation
  const livePreview = useMemo(() => {
    if (!modalOpen || (!formRepeatYearly && !formBirthYear && !legacyYear)) return null;
    try {
      const bYear = formBirthYear.trim() ? parseInt(formBirthYear.trim(), 10) : null;
      return previewConversion({
        calendar_type: formCalendarType,
        month: formMonth,
        day,
        is_anniversary: formIsAnniversary,
        created_at: editingItem?.created_at,
        birth_year: bYear,
        is_leap_month: formIsLeapMonth,
        repeat_yearly: formRepeatYearly,
      });
    } catch {
      return null;
    }
  }, [modalOpen, formCalendarType, formMonth, day, formBirthYear, formIsLeapMonth, formRepeatYearly, formIsAnniversary, editingItem, legacyYear]);

  // Save Item
  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    if (!formName.trim()) {
      showToast('请输入姓名或纪念日名称', 'info');
      return;
    }

    const parsedYear = formBirthYear.trim() ? parseInt(formBirthYear.trim(), 10) : null;
    const birthYear = parsedYear !== null && Number.isInteger(parsedYear) ? parsedYear : null;

    const payload = {
      name: formName.trim(),
      relationship: formRelationship.trim() || '家人',
      is_anniversary: formIsAnniversary,
      calendar_type: formCalendarType,
      month: Number(formMonth),
      day,
      birth_year: birthYear,
      is_leap_month: formCalendarType === 'lunar' ? formIsLeapMonth : 0,
      repeat_yearly: formRepeatYearly,
      remind_days: inheritReminders ? null : formRemindDays,
      notes: formNotes.trim(),
    };

    savingRef.current = true;
    setSaving(true);
    try {
      if (editingItem) {
        await window.electronAPI.family.update(editingItem.id, payload);
        showToast('记录更新成功');
      } else {
        await window.electronAPI.family.create(payload);
        showToast('已添加家人/纪念日');
      }
      setModalOpen(false);
      await refreshFamily();
    } catch (error) {
      showToast(`保存失败: ${errorText(error)}`, 'error');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // Delete
  const handleDeleteItem = async (id: string) => {
    try {
      await window.electronAPI.family.delete(id);
      await refreshFamily();
      showToast('已删除记录');
      setConfirmDeleteId(null);
    } catch (error) {
      showToast(`删除失败: ${errorText(error)}`, 'error');
    }
  };

  // Toggle remind days in form
  const handleToggleRemindDay = (days: number) => {
    setFormRemindDays((prev) =>
      prev.includes(days) ? prev.filter((d) => d !== days) : [...prev, days].sort((a, b) => b - a)
    );
  };

  return (
    <div className="page-container legacy-page space-y-4 family-page">
      <header className="page-heading">
        <h2>家人与纪念日</h2>
        <button type="button" onClick={handleOpenCreate} className="button primary">
          <Plus size={17} />新增家人或纪念日
        </button>
      </header>

      {/* Filters */}
      <div className="surface p-3.5 flex flex-col sm:flex-row items-center justify-between gap-3">
        {/* Tabs */}
        <div data-tabs className="flex items-center gap-1 text-xs flex-wrap">
          {[
            { id: 'all', label: '全部', count: tabCounts.all },
            { id: 'upcoming', label: '14天内临近', count: tabCounts.upcoming, highlight: true },
            { id: 'lunar', label: '🏮 农历日程', count: tabCounts.lunar },
            { id: 'birthday', label: '家人生日', count: tabCounts.birthday },
            { id: 'anniversary', label: '纪念日', count: tabCounts.anniversary },
            { id: 'solar', label: '公历日程', count: tabCounts.solar },
          ].map((tab) => (
            <button
              type="button"
              key={tab.id}
              aria-pressed={filterType === tab.id}
              onClick={() => setFilterType(tab.id as typeof filterType)}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${
                filterType === tab.id
                  ? 'bg-danger-soft text-danger-ink font-semibold shadow-xs'
                  : 'text-secondary hover:bg-wash'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-xs px-1.5 py-0.5 rounded-full font-bold ${
                  tab.highlight && tab.count > 0
                    ? 'bg-danger-soft text-danger-ink'
                    : filterType === tab.id
                    ? 'bg-danger-soft text-danger-ink'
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
          <Search className="w-3.5 h-3.5 text-secondary absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索姓名、农历、生肖、礼物..."
            className="w-full bg-wash border border-stroke rounded-lg pl-8 pr-7 py-1.5 text-xs text-ink placeholder-secondary focus:outline-none focus:ring-2 focus:ring-danger-line"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="清除纪念日搜索"
              className="absolute right-2 top-2 text-secondary hover:text-ink transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Grid of Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredList.length === 0 ? (
          <div className="col-span-full">
            <EmptyState
              icon={Heart}
              title="暂无匹配记录"
              description="还没有录入符合条件的家人或纪念日，点击上方“添加家人或纪念日”记录重要日子吧！"
              actionText="添加家人或纪念日"
              onAction={handleOpenCreate}
            />
          </div>
        ) : (
          filteredList.map((item) => {
            const isToday = item.days_remaining === 0;
            const isUrgent = item.days_remaining !== undefined && item.days_remaining >= 0 && item.days_remaining <= 3;
            const isLunar = item.calendar_type === 'lunar';

            return (
              <div
                key={item.id}
                className={`bg-pane rounded-xl border p-4 shadow-sm flex flex-col justify-between transition-colors hover:shadow-md ${
                  isToday
                    ? 'border-danger-line ring-2 ring-danger-line bg-danger-soft'
                    : isUrgent
                    ? 'border-warning-line'
                    : 'border-stroke hover:border-action-line'
                }`}
              >
                <div>
                  {/* Top line */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-10 h-10 rounded-full bg-danger-soft text-danger-ink flex items-center justify-center font-bold text-base shrink-0 shadow-inner">
                        {item.is_anniversary ? '💍' : '🎂'}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-bold text-ink">{item.name}</h3>
                          <span className="text-xs px-1.5 py-0.5 rounded bg-wash text-secondary font-medium">
                            {item.relationship}
                          </span>
                        </div>

                        {/* Calendar Badge & Festival */}
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          {isLunar ? (
                            <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-warning-soft text-warning-ink border border-warning-line">
                              🏮 农历
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-sky-soft text-sky-ink border border-sky-line">
                              ☀️ 公历
                            </span>
                          )}

                          {item.festival && (
                            <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-danger-soft text-danger-ink border border-danger-line">
                              🏮 {item.festival}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Countdown pill */}
                    <div className="text-right shrink-0">
                      <span
                        className={`inline-block px-2.5 py-1 rounded-full text-xs font-bold ${
                          isToday
                            ? 'bg-danger-solid text-onsolid animate-pulse shadow-sm'
                            : isUrgent
                            ? 'bg-warning-soft text-warning-ink border border-warning-line'
                            : 'bg-wash text-ink'
                        }`}
                      >
                        {isToday ? '🎉 就是今天！' : daysLabel(item.days_remaining ?? 0)}
                      </span>
                    </div>
                  </div>

                  {/* Date details box */}
                  <div className="mt-3.5 bg-wash rounded-xl p-3 space-y-2 text-xs text-secondary border border-rule">
                    {/* Primary Date Highlight */}
                    <div className="flex items-baseline justify-between">
                      <span className="text-secondary font-medium">设定日期：</span>
                      <span className="font-bold text-ink text-sm">
                        {item.formatted_date}
                      </span>
                    </div>

                    {/* Next Celebration Date with weekday */}
                    <div className="flex items-baseline justify-between">
                      <span className="text-secondary font-medium">{item.repeat_yearly ? '下一次庆祝' : '活动日期'}：</span>
                      <div className="text-right">
                        <span className="font-mono font-bold text-action-ink">
                          {item.next_date}
                        </span>
                        <span className="text-xs text-secondary ml-1">
                          ({item.next_weekday})
                        </span>
                      </div>
                    </div>

                    {/* Dual Calendar Counterpart */}
                    <div className="flex items-center justify-between text-xs text-secondary pt-1 border-t border-stroke">
                      <span>{isLunar ? '农历年干支：' : '农历对应：'}</span>
                      <span className="font-medium text-ink">
                        {isLunar ? item.next_lunar_full : item.next_lunar_date}
                      </span>
                    </div>

                    {/* Shengxiao & Age if birth year provided */}
                    {(item.shengxiao || (item.upcoming_age !== null && item.upcoming_age !== undefined)) && (
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs bg-warning-soft border border-warning-line rounded-lg px-2 py-1 text-warning-ink font-medium">
                        <span className="min-w-0">
                          🐾 属相：属{item.shengxiao || '未知'}
                          {item.ganzhi ? ` (${item.birth_year}年·${item.ganzhi}年)` : item.birth_year ? ` (${item.birth_year}年)` : ''}
                        </span>
                        {item.upcoming_age !== null && item.upcoming_age !== undefined && (
                          <span className="text-danger-ink font-bold whitespace-nowrap shrink-0">
                            满 {item.upcoming_age} 周岁
                          </span>
                        )}
                      </div>
                    )}

                    {/* Rule calibration note if any */}
                    {item.rule_note && (
                      <div className="text-xs text-warning-ink bg-warning-soft p-1.5 rounded flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{item.rule_note}</span>
                      </div>
                    )}
                  </div>

                  {/* Notes & Gifts */}
                  {item.notes && (
                    <div className="mt-2.5 text-xs text-secondary bg-warning-soft border border-warning-line p-2.5 rounded-lg leading-relaxed">
                      <span className="font-bold text-warning-ink mb-0.5 flex items-center gap-1">
                        <Gift className="w-3.5 h-3.5 text-warning-ink" />
                        <span>喜好与礼物清单：</span>
                      </span>
                      {item.notes}
                    </div>
                  )}
                </div>

                {/* Footer action buttons */}
                <div className="mt-3 pt-2.5 border-t border-rule flex items-center justify-between text-xs text-secondary">
                  <div className="flex items-center gap-1">
                    <Bell className="w-3.5 h-3.5 text-secondary" />
                    <span>{(item.remind_days ?? defaultDays).length ? '提前 '+(item.remind_days ?? defaultDays).join(' / ')+' 天' : '关闭提醒'}</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="编辑"
                      onClick={() => handleOpenEdit(item)}
                      className="p-1.5 hover:text-action-ink hover:bg-action-soft rounded-lg transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="删除"
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="p-1.5 hover:text-danger-ink hover:bg-danger-soft rounded-lg transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <Dialog title={editingItem ? '编辑家人资料或纪念日' : '新增家人或纪念日'} onClose={() => { if (!saving) setModalOpen(false); }} className="form-dialog">
            <div className="px-6 py-4 border-b border-rule flex items-center justify-between bg-wash">
              <h3 className="text-base font-bold text-ink flex items-center gap-2">
                <span>{editingItem ? '编辑家人资料或纪念日' : '添加家人资料或纪念日'}</span>
              </h3>
              <button
                type="button"
                onClick={() => { if (!saving) setModalOpen(false); }}
                aria-label="关闭家人和纪念日编辑器"
                className="icon-button"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="p-6 overflow-y-auto space-y-4 flex-1">
              {/* Type Switch */}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setFormIsAnniversary(0)}
                  aria-pressed={!formIsAnniversary}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                    formIsAnniversary === 0
                      ? 'bg-danger-soft text-danger-ink border-danger-line'
                      : 'bg-wash text-secondary border-stroke'
                  }`}
                >
                  🎂 家人生日
                </button>
                <button
                  type="button"
                  onClick={() => setFormIsAnniversary(1)}
                  aria-pressed={!!formIsAnniversary}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                    formIsAnniversary === 1
                      ? 'bg-danger-soft text-danger-ink border-danger-line'
                      : 'bg-wash text-secondary border-stroke'
                  }`}
                >
                  💍 纪念日 / 特殊日子
                </button>
              </div>

              {/* Name & Relationship */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="family-name" className="block text-xs font-semibold text-ink mb-1">
                    {formIsAnniversary ? '纪念日名称' : '姓名或称呼'}{' '}
                    <span className="text-danger-ink">*</span>
                  </label>
                  <input id="family-name"
                    type="text"
                    required
                    value={formName}
                    aria-label={formIsAnniversary ? '纪念日名称' : '姓名或称呼'}
                    data-initial-focus
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder={formIsAnniversary ? '例如：结婚纪念日' : '例如：母亲、父亲、爱人'}
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-danger-line"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">与我的关系</label>
                  <SuggestInput label="与我的关系" items={relationshipPresets} value={formRelationship} onValueChange={setFormRelationship} placeholder="母亲、伴侣或其他称呼" />
                </div>
              </div>

              {/* Calendar Type Segmented Control - Highlight Lunar for Chinese users */}
              <div>
                <label className="block text-xs font-semibold text-ink mb-1.5">
                  历法选择 <span className="text-warning-ink font-normal">(中国人过生日多用农历/阴历)</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormCalendarType('lunar')}
                    aria-pressed={formCalendarType === 'lunar'}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      formCalendarType === 'lunar'
                        ? 'bg-warning-soft text-warning-ink border-warning-line shadow-sm ring-1 ring-warning-line'
                        : 'bg-wash text-secondary border-stroke hover:bg-raised'
                    }`}
                  >
                    <span>🏮 农历 (阴历)</span>
                    <span className="text-xs px-1 py-0.5 rounded bg-warning-soft text-warning-ink font-bold">
                      推荐
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormCalendarType('solar')}
                    aria-pressed={formCalendarType === 'solar'}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      formCalendarType === 'solar'
                        ? 'bg-sky-soft text-sky-ink border-sky-line shadow-sm ring-1 ring-sky-line'
                        : 'bg-wash text-secondary border-stroke hover:bg-raised'
                    }`}
                  >
                    <span>☀️ 公历 (阳历)</span>
                    <span className="text-xs px-1 py-0.5 rounded bg-raised text-ink">
                      常用
                    </span>
                  </button>
                </div>
              </div>

              {/* Month / Day Selectors */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    {formCalendarType === 'lunar' ? '农历月份' : '公历月份'}
                  </label>
                  <Picker aria-label="月份"
                    value={formMonth}
                    onValueChange={value => setFormMonth(Number(value))}
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-danger-line font-medium"
                  >
                    {formCalendarType === 'lunar'
                      ? LUNAR_MONTHS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))
                      : Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                          <option key={m} value={m}>
                            {m} 月
                          </option>
                        ))}
                  </Picker>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">
                    {formCalendarType === 'lunar' ? '农历日期' : '公历日期'}
                  </label>
                  <Picker aria-label="日期"
                    value={day}
                    onValueChange={value => setFormDay(Number(value))}
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-danger-line font-medium"
                  >
                    {formCalendarType === 'lunar'
                      ? LUNAR_DAYS.map((d) => (
                          <option key={d.value} value={d.value}>
                            {d.label}
                          </option>
                        ))
                      : Array.from({ length: maxDay }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={d}>
                            {d} 日
                          </option>
                        ))}
                  </Picker>
                </div>
              </div>

              {/* Leap month & Birth Year */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                {formCalendarType === 'lunar' ? (
                  <div key="lunar" className="state-enter flex items-center gap-2 pt-2">
                    <Checkbox
                      id="leapMonthCheck"
                      checked={formIsLeapMonth === 1}
                      onChange={(e) => setFormIsLeapMonth(e.target.checked ? 1 : 0)}
                      className="rounded text-warning-ink focus:ring-warning-line"
                    />
                    <label htmlFor="leapMonthCheck" className="text-xs text-ink cursor-pointer select-none">
                      是农历闰月生日 (如遇非闰年自动顺延)
                    </label>
                  </div>
                ) : (
                  <div key="solar" className="state-enter text-xs text-secondary">
                    * 遇到平年2月29日生日，自动按2月28日平滑提醒
                  </div>
                )}

                <div>
                  <label htmlFor="family-year" className="block text-xs font-semibold text-ink mb-1">
                    {formIsAnniversary ? '纪念日年份' : '出生年份'}{formRepeatYearly || legacyYear ? '（选填）' : '（必填）'}
                  </label>
                  <input id="family-year"
                    type="number"
                    min={1900}
                    max={2099}
                    required={!formRepeatYearly && !legacyYear}
                    aria-label={formIsAnniversary ? '纪念日年份' : '出生年份'}
                    value={formBirthYear}
                    onChange={(e) => setFormBirthYear(e.target.value)}
                    placeholder={!formRepeatYearly && legacyYear ? `这条记录按 ${legacyYear} 年计算` : '例如：1990'}
                    className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none"
                  />
                </div>
              </div>

              {/* Live Real-Time Conversion & Countdown Preview Box */}
              <label className="setting-row">
                <span>每年重复</span>
                <input type="checkbox" role="switch" checked={!!formRepeatYearly}
                  onChange={e => setFormRepeatYearly(Number(e.target.checked))} />
              </label>
              {livePreview && (
                <div className="bg-gradient-to-r from-warning-soft to-danger-soft border border-warning-line rounded-xl p-3.5 space-y-1.5 text-xs text-ink shadow-xs">
                  <div className="flex items-center justify-between text-warning-ink font-bold pb-1 border-b border-warning-line">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-warning-ink" />
                      <span>实时换算与庆祝预览</span>
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded-full font-bold bg-warning-soft text-warning-ink">
                      {daysLabel(livePreview.diff_days)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-0.5">
                    <span className="text-secondary">下一次庆祝公历：</span>
                    <span className="font-semibold text-action-ink">{livePreview.solar_desc}</span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-secondary">对应农历：</span>
                    <span className="font-semibold text-warning-ink">{livePreview.lunar_desc}</span>
                  </div>

                  {livePreview.festival && (
                    <div className="flex items-center justify-between">
                      <span className="text-secondary">传统节日：</span>
                      <span className="font-bold text-danger-ink">🏮 {livePreview.festival}</span>
                    </div>
                  )}

                  {(livePreview.shengxiao || livePreview.upcoming_age !== null) && (
                    <div className="flex items-center justify-between">
                      <span className="text-secondary">生肖属相与年龄：</span>
                      <span className="font-semibold text-success-ink">
                        🐾 属{livePreview.shengxiao || '未知'}
                        {livePreview.ganzhi ? ` (${livePreview.ganzhi}年)` : ''}
                        {livePreview.upcoming_age !== null ? ` · 将满 ${livePreview.upcoming_age} 周岁` : ''}
                      </span>
                    </div>
                  )}

                  {livePreview.rule_note && (
                    <div className="text-xs text-warning-ink bg-pane p-1.5 rounded">
                      ⚠️ 提示：{livePreview.rule_note}
                    </div>
                  )}
                </div>
              )}

              {/* Reminder Lead Days */}
              <div>
                <label className="block text-xs font-semibold text-ink mb-1.5">
                  提前提醒
                </label>
                <label className="setting-row"><span>跟随默认提醒</span><input type="checkbox" role="switch" checked={inheritReminders}
                  onChange={e=>{setInheritReminders(e.target.checked);if(!e.target.checked)setFormRemindDays(defaultDays);}}/></label>
                <div className="flex items-center gap-2 flex-wrap">
                  {[
                    { days: 14, label: '提前 14 天' },
                    { days: 7, label: '提前 7 天' },
                    { days: 3, label: '提前 3 天' },
                    { days: 1, label: '提前 1 天' },
                    { days: 0, label: '当天提醒' },
                  ].map((lead) => {
                    const checked = (inheritReminders ? defaultDays : formRemindDays).includes(lead.days);
                    return (
                      <button
                        type="button"
                        key={lead.days} disabled={inheritReminders} aria-pressed={checked}
                        onClick={() => handleToggleRemindDay(lead.days)}
                        className={`px-3 py-1 text-xs rounded-lg border transition-colors ${
                          checked
                            ? 'bg-danger-soft text-danger-ink border-danger-line font-semibold'
                            : 'bg-wash text-secondary border-stroke hover:bg-raised'
                        }`}
                      >
                        {lead.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Notes and Gift Ideas */}
              <div>
                <label htmlFor="family-notes" className="block text-xs font-semibold text-ink mb-1">
                  喜好、礼物想法与备忘
                </label>
                <textarea id="family-notes"
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="例如：喜欢品茶或阅读；计划赠送羊绒开衫或预订特定餐厅..."
                  className="w-full bg-wash border border-stroke rounded-lg px-3 py-2 text-xs text-ink focus:outline-none resize-none"
                />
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
                  className="button danger"
                >
                  {saving ? '保存中…' : '保存记录'}
                </button>
              </div>
            </form>
        </Dialog>
      )}

      {/* Delete confirm */}
      <ConfirmModal
        isOpen={Boolean(confirmDeleteId)}
        title="删除记录"
        message="确定要删除该记录吗？此操作不可撤销。"
        isDanger={true}
        confirmText="删除"
        onConfirm={async () => { if (confirmDeleteId) await handleDeleteItem(confirmDeleteId); }}
        onCancel={() => setConfirmDeleteId(null)}
      />
    </div>
  );
};
