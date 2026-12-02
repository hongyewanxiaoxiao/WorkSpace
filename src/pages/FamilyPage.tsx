import React, { useState, useMemo, useEffect } from 'react';
import { useWorkbench } from '../contexts/WorkbenchContext';
import { FamilyMember } from '../types';
import {
  Heart,
  Plus,
  Calendar,
  Gift,
  Bell,
  Sparkles,
  Trash2,
  Edit2,
  X,
  Cake,
  AlertCircle,
  Clock,
  Compass,
} from 'lucide-react';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Dialog } from '../components/common/Dialog';
import { EmptyState } from '../components/common/EmptyState';
import { LUNAR_MONTHS, LUNAR_DAYS, previewConversion } from '../lib/lunar';

export const FamilyPage: React.FC = () => {
  const { familyMembers, refreshFamily, showToast, recordTarget, consumeRecordTarget } = useWorkbench();

  // Filter
  const [filterType, setFilterType] = useState<'all' | 'upcoming' | 'lunar' | 'solar' | 'birthday' | 'anniversary'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingItem, setEditingItem] = useState<FamilyMember | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form Fields - Default calendar_type to 'lunar' for Chinese users
  const [formName, setFormName] = useState('');
  const [formRelationship, setFormRelationship] = useState('家人');
  const [formIsAnniversary, setFormIsAnniversary] = useState(0); // 0 = 生日, 1 = 纪念日
  const [formCalendarType, setFormCalendarType] = useState<'lunar' | 'solar'>('lunar');
  const [formMonth, setFormMonth] = useState(8);
  const [formDay, setFormDay] = useState(15);
  const [formBirthYear, setFormBirthYear] = useState<string>(''); // string for easy empty check
  const [formIsLeapMonth, setFormIsLeapMonth] = useState(0);
  const [formRepeatYearly, setFormRepeatYearly] = useState(1);
  const [formRemindDays, setFormRemindDays] = useState<number[]>([7, 1, 0]);
  const [formNotes, setFormNotes] = useState('');

  // Relationships presets
  const relationshipPresets = ['母亲', '父亲', '伴侣', '孩子', '祖父', '祖母', '兄弟姐妹', '好友', '重要伙伴', '其他'];

  // Filter items
  const filteredList = useMemo(() => {
    return familyMembers.filter((item) => {
      if (filterType === 'upcoming') {
        if (item.days_remaining === undefined || item.days_remaining > 14) return false;
      } else if (filterType === 'lunar') {
        if (item.calendar_type !== 'lunar') return false;
      } else if (filterType === 'solar') {
        if (item.calendar_type !== 'solar') return false;
      } else if (filterType === 'birthday') {
        if (item.is_anniversary) return false;
      } else if (filterType === 'anniversary') {
        if (!item.is_anniversary) return false;
      }

      if (searchQuery.trim()) {
        const term = searchQuery.toLowerCase();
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
    setFormRemindDays([7, 1, 0]);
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
    setFormRemindDays(item.remind_days || [7, 1, 0]);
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
    try {
      const bYear = formBirthYear.trim() ? parseInt(formBirthYear.trim(), 10) : null;
      return previewConversion({
        calendar_type: formCalendarType,
        month: formMonth,
        day: formDay,
        birth_year: bYear,
        is_leap_month: formIsLeapMonth,
        repeat_yearly: formRepeatYearly,
      });
    } catch {
      return null;
    }
  }, [formCalendarType, formMonth, formDay, formBirthYear, formIsLeapMonth, formRepeatYearly]);

  // Save Item
  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!formName.trim()) {
      showToast('请输入姓名或纪念日名称', 'info');
      return;
    }

    const birthYear = formBirthYear.trim() ? parseInt(formBirthYear.trim(), 10) : null;

    const payload = {
      name: formName.trim(),
      relationship: formRelationship.trim() || '家人',
      is_anniversary: formIsAnniversary,
      calendar_type: formCalendarType,
      month: Number(formMonth),
      day: Number(formDay),
      birth_year: birthYear,
      is_leap_month: formIsLeapMonth,
      repeat_yearly: formRepeatYearly,
      remind_days: formRemindDays,
      notes: formNotes.trim(),
    };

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
    } catch (err: any) {
      showToast(`保存失败: ${err.message}`, 'error');
    } finally {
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
    } catch (err: any) {
      showToast(`删除失败: ${err.message}`, 'error');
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
        <div className="flex items-center gap-1 text-xs flex-wrap">
          {[
            { id: 'all', label: '全部', count: familyMembers.length },
            {
              id: 'upcoming',
              label: '14天内临近',
              count: familyMembers.filter((f) => f.days_remaining !== undefined && f.days_remaining <= 14).length,
              highlight: true,
            },
            {
              id: 'lunar',
              label: '🏮 农历日程',
              count: familyMembers.filter((f) => f.calendar_type === 'lunar').length,
            },
            {
              id: 'birthday',
              label: '家人生日',
              count: familyMembers.filter((f) => !f.is_anniversary).length,
            },
            {
              id: 'anniversary',
              label: '纪念日',
              count: familyMembers.filter((f) => f.is_anniversary).length,
            },
            {
              id: 'solar',
              label: '公历日程',
              count: familyMembers.filter((f) => f.calendar_type === 'solar').length,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilterType(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${
                filterType === tab.id
                  ? 'bg-rose-50 text-rose-700 font-semibold shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                  tab.highlight && tab.count > 0
                    ? 'bg-rose-100 text-rose-800'
                    : filterType === tab.id
                    ? 'bg-rose-200/60 text-rose-900'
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
            placeholder="搜索姓名、农历、生肖、礼物..."
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
          />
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
                className={`bg-white rounded-xl border p-4 shadow-sm flex flex-col justify-between transition-all hover:shadow-md ${
                  isToday
                    ? 'border-rose-400 ring-2 ring-rose-200 bg-rose-50/20'
                    : isUrgent
                    ? 'border-amber-300'
                    : 'border-slate-200/80 hover:border-slate-300'
                }`}
              >
                <div>
                  {/* Top line */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center font-bold text-base shrink-0 shadow-inner">
                        {item.is_anniversary ? '💍' : '🎂'}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-bold text-slate-800">{item.name}</h3>
                          <span className="text-[11px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-medium">
                            {item.relationship}
                          </span>
                        </div>

                        {/* Calendar Badge & Festival */}
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          {isLunar ? (
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                              🏮 农历
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
                              ☀️ 公历
                            </span>
                          )}

                          {item.festival && (
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              🏮 {item.festival}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Countdown pill */}
                    <div className="text-right shrink-0">
                      <span
                        className={`inline-block px-2.5 py-0.8 rounded-full text-xs font-bold ${
                          isToday
                            ? 'bg-rose-500 text-white animate-pulse shadow-sm'
                            : isUrgent
                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isToday ? '🎉 就是今天！' : `还有 ${item.days_remaining} 天`}
                      </span>
                    </div>
                  </div>

                  {/* Date details box */}
                  <div className="mt-3.5 bg-slate-50/80 rounded-xl p-3 space-y-2 text-xs text-slate-600 border border-slate-100">
                    {/* Primary Date Highlight */}
                    <div className="flex items-baseline justify-between">
                      <span className="text-slate-400 font-medium">设定日期：</span>
                      <span className="font-bold text-slate-900 text-sm">
                        {item.formatted_date}
                      </span>
                    </div>

                    {/* Next Celebration Date with weekday */}
                    <div className="flex items-baseline justify-between">
                      <span className="text-slate-400 font-medium">下一次庆祝：</span>
                      <div className="text-right">
                        <span className="font-mono font-bold text-blue-700">
                          {item.next_date}
                        </span>
                        <span className="text-[11px] text-slate-500 ml-1">
                          ({item.next_weekday})
                        </span>
                      </div>
                    </div>

                    {/* Dual Calendar Counterpart */}
                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200/50">
                      <span>{isLunar ? '农历年干支：' : '农历对应：'}</span>
                      <span className="font-medium text-slate-700">
                        {isLunar ? item.next_lunar_full : item.next_lunar_date}
                      </span>
                    </div>

                    {/* Shengxiao & Age if birth year provided */}
                    {(item.shengxiao || (item.upcoming_age !== null && item.upcoming_age !== undefined)) && (
                      <div className="flex items-center justify-between text-xs bg-amber-50/70 border border-amber-200/60 rounded-lg px-2 py-1 text-amber-900 font-medium">
                        <span>
                          🐾 属相：属{item.shengxiao || '未知'}
                          {item.ganzhi ? ` (${item.birth_year}年·${item.ganzhi}年)` : item.birth_year ? ` (${item.birth_year}年)` : ''}
                        </span>
                        {item.upcoming_age !== null && item.upcoming_age !== undefined && (
                          <span className="text-rose-600 font-bold">
                            满 {item.upcoming_age} 周岁
                          </span>
                        )}
                      </div>
                    )}

                    {/* Rule calibration note if any */}
                    {item.rule_note && (
                      <div className="text-[10px] text-amber-700 bg-amber-50 p-1.5 rounded flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{item.rule_note}</span>
                      </div>
                    )}
                  </div>

                  {/* Notes & Gifts */}
                  {item.notes && (
                    <div className="mt-2.5 text-xs text-slate-600 bg-amber-50/50 border border-amber-200/50 p-2.5 rounded-lg leading-relaxed">
                      <span className="font-bold text-amber-900 block mb-0.5 flex items-center gap-1">
                        <Gift className="w-3.5 h-3.5 text-amber-600" />
                        <span>喜好与礼物清单：</span>
                      </span>
                      {item.notes}
                    </div>
                  )}
                </div>

                {/* Footer action buttons */}
                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                  <div className="flex items-center gap-1">
                    <Bell className="w-3.5 h-3.5 text-slate-400" />
                    <span>提前: {(item.remind_days || [7, 1, 0]).join(' / ')} 天</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      title="编辑"
                      onClick={() => handleOpenEdit(item)}
                      className="p-1 hover:text-blue-600 rounded"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      title="删除"
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="p-1 hover:text-rose-600 rounded"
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
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <span>{editingItem ? '编辑家人资料或纪念日' : '添加家人资料或纪念日'}</span>
              </h3>
              <button
                onClick={() => { if (!saving) setModalOpen(false); }}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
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
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                    formIsAnniversary === 0
                      ? 'bg-rose-50 text-rose-700 border-rose-300'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  🎂 家人生日
                </button>
                <button
                  type="button"
                  onClick={() => setFormIsAnniversary(1)}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                    formIsAnniversary === 1
                      ? 'bg-rose-50 text-rose-700 border-rose-300'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  💍 纪念日 / 特殊日子
                </button>
              </div>

              {/* Name & Relationship */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {formIsAnniversary ? '纪念日名称' : '姓名或称呼'}{' '}
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder={formIsAnniversary ? '例如：结婚纪念日' : '例如：母亲、父亲、爱人'}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">与我的关系</label>
                  <input
                    type="text"
                    list="relation-presets"
                    value={formRelationship}
                    onChange={(e) => setFormRelationship(e.target.value)}
                    placeholder="例如：母亲、父亲、伴侣"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                  <datalist id="relation-presets">
                    {relationshipPresets.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Calendar Type Segmented Control - Highlight Lunar for Chinese users */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  历法选择 <span className="text-amber-700 font-normal">(中国人过生日多用农历/阴历)</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormCalendarType('lunar')}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      formCalendarType === 'lunar'
                        ? 'bg-amber-50 text-amber-900 border-amber-300 shadow-sm ring-1 ring-amber-200'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>🏮 农历 (阴历)</span>
                    <span className="text-[10px] px-1 py-0.2 rounded bg-amber-200/70 text-amber-900 font-bold">
                      推荐
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormCalendarType('solar')}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      formCalendarType === 'solar'
                        ? 'bg-sky-50 text-sky-900 border-sky-300 shadow-sm ring-1 ring-sky-200'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>☀️ 公历 (阳历)</span>
                    <span className="text-[10px] px-1 py-0.2 rounded bg-slate-200 text-slate-700">
                      常用
                    </span>
                  </button>
                </div>
              </div>

              {/* Month / Day Selectors */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {formCalendarType === 'lunar' ? '农历月份' : '公历月份'}
                  </label>
                  <select
                    value={formMonth}
                    onChange={(e) => setFormMonth(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 font-medium"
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
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {formCalendarType === 'lunar' ? '农历日期' : '公历日期'}
                  </label>
                  <select
                    value={formDay}
                    onChange={(e) => setFormDay(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 font-medium"
                  >
                    {formCalendarType === 'lunar'
                      ? LUNAR_DAYS.map((d) => (
                          <option key={d.value} value={d.value}>
                            {d.label}
                          </option>
                        ))
                      : Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={d}>
                            {d} 日
                          </option>
                        ))}
                  </select>
                </div>
              </div>

              {/* Leap month & Birth Year */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                {formCalendarType === 'lunar' ? (
                  <div className="flex items-center gap-2 pt-2">
                    <input
                      type="checkbox"
                      id="leapMonthCheck"
                      checked={formIsLeapMonth === 1}
                      onChange={(e) => setFormIsLeapMonth(e.target.checked ? 1 : 0)}
                      className="rounded text-amber-600 focus:ring-amber-500"
                    />
                    <label htmlFor="leapMonthCheck" className="text-xs text-slate-700 cursor-pointer select-none">
                      是农历闰月生日 (如遇非闰年自动顺延)
                    </label>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400">
                    * 遇到平年2月29日生日，自动按2月28日平滑提醒
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    出生年份 (选填，自动换算属相干支)
                  </label>
                  <input
                    type="number"
                    min={1900}
                    max={2099}
                    value={formBirthYear}
                    onChange={(e) => setFormBirthYear(e.target.value)}
                    placeholder="例如：1990 (不填则不推算年龄)"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none"
                  />
                </div>
              </div>

              {/* Live Real-Time Conversion & Countdown Preview Box */}
              {livePreview && (
                <div className="bg-gradient-to-r from-amber-50/70 to-rose-50/60 border border-amber-200/80 rounded-xl p-3.5 space-y-1.5 text-xs text-slate-700 shadow-xs">
                  <div className="flex items-center justify-between text-amber-950 font-bold pb-1 border-b border-amber-200/50">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                      <span>实时换算与庆祝预览</span>
                    </span>
                    <span className="text-[11px] px-2 py-0.2 rounded-full font-bold bg-amber-100 text-amber-800">
                      还有 {livePreview.diff_days} 天
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-0.5">
                    <span className="text-slate-500">下一次庆祝公历：</span>
                    <span className="font-semibold text-blue-700">{livePreview.solar_desc}</span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">对应农历：</span>
                    <span className="font-semibold text-amber-900">{livePreview.lunar_desc}</span>
                  </div>

                  {livePreview.festival && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">传统节日：</span>
                      <span className="font-bold text-rose-600">🏮 {livePreview.festival}</span>
                    </div>
                  )}

                  {(livePreview.shengxiao || livePreview.upcoming_age !== null) && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">生肖属相与年龄：</span>
                      <span className="font-semibold text-emerald-700">
                        🐾 属{livePreview.shengxiao || '未知'}
                        {livePreview.ganzhi ? ` (${livePreview.ganzhi}年)` : ''}
                        {livePreview.upcoming_age !== null ? ` · 将满 ${livePreview.upcoming_age} 周岁` : ''}
                      </span>
                    </div>
                  )}

                  {livePreview.rule_note && (
                    <div className="text-[11px] text-amber-800 bg-white/70 p-1.5 rounded">
                      ⚠️ 提示：{livePreview.rule_note}
                    </div>
                  )}
                </div>
              )}

              {/* Reminder Lead Days */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  提前提醒设置 (多选)
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  {[
                    { days: 14, label: '提前 14 天' },
                    { days: 7, label: '提前 7 天' },
                    { days: 3, label: '提前 3 天' },
                    { days: 1, label: '提前 1 天' },
                    { days: 0, label: '当天提醒' },
                  ].map((lead) => {
                    const checked = formRemindDays.includes(lead.days);
                    return (
                      <button
                        type="button"
                        key={lead.days}
                        onClick={() => handleToggleRemindDay(lead.days)}
                        className={`px-3 py-1 text-xs rounded-lg border transition-colors ${
                          checked
                            ? 'bg-rose-50 text-rose-700 border-rose-300 font-semibold'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  喜好、礼物想法与备忘
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="例如：喜欢品茶或阅读；计划赠送羊绒开衫或预订特定餐厅..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none resize-none"
                />
              </div>

              {/* Buttons */}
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
                  className="px-5 py-2 text-xs font-semibold text-white bg-rose-500 hover:bg-rose-600 rounded-lg shadow-sm"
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
