import React, { useMemo } from 'react';
import { PanelLeftClose, PanelLeftOpen, Bot, CalendarHeart, ClipboardList, LayoutGrid, NotebookPen, Wallet, Settings, UserRound } from 'lucide-react';
import { useAppearance, useMedia } from '../../appearance/Appearance';
import { useWorkbench } from '../../contexts/WorkbenchContext';

const navigation = [
  { id: 'dashboard', label: '今日总览', icon: LayoutGrid },
  { id: 'tasks', label: '任务与项目', icon: ClipboardList },
  { id: 'notes', label: '随手记', icon: NotebookPen },
  { id: 'ledger', label: '记账本', icon: Wallet },
  { id: 'family', label: '家人与纪念日', icon: CalendarHeart },
  { id: 'ai-console', label: 'AI 控制台', icon: Bot },
  { id: 'profile', label: '个人资料', icon: UserRound },
  { id: 'settings', label: '设置与备份', icon: Settings },
] as const;

export const Sidebar: React.FC = () => {
  const { currentTab, setCurrentTab, tasks, today, userProfile, ready } = useWorkbench();
  const { options: { sidebar_mode: mode }, change } = useAppearance();
  const narrow = useMedia('(max-width: 1080px)');
  const compact = mode === 'compact' || (mode === 'auto' && narrow);
  const toggleLabel = compact ? '展开导航' : '收起导航';
  const pending = useMemo(() => tasks.filter(task =>
    !task.is_deleted && !task.is_archived && task.status !== 'completed' && task.plan_date && task.plan_date <= today,
  ).length, [tasks, today]);
  const nickname = userProfile?.nickname || '工作台主人';

  return (
    <aside className="app-sidebar" data-compact={compact}>
      <div className="app-brand">
        <div className="app-brand-icon" aria-hidden="true"><img src="./icon.svg" alt="" width="42" height="42" /></div>
        <h1>我的工作台</h1>
        <button className="collapse-nav" type="button" aria-expanded={!compact} aria-controls="workbench-nav"
          aria-label={toggleLabel} title={toggleLabel} disabled={!ready}
          onClick={() => change({ sidebar_mode: compact ? 'expanded' : 'compact' })}>
          <PanelLeftClose size={17} className="collapse-nav-close" aria-hidden="true" />
          <PanelLeftOpen size={17} className="collapse-nav-open" aria-hidden="true" />
        </button>
      </div>
      <nav id="workbench-nav" data-tabs="vertical" aria-label="工作台导航">
        {navigation.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" className="nav-button" title={label} aria-label={label} disabled={!ready}
            aria-current={currentTab === id ? 'page' : undefined} onClick={() => void setCurrentTab(id)}>
            <Icon size={19} strokeWidth={1.8} />
            <span>{label}</span>
            {id === 'tasks' && pending > 0 && <span className="nav-count" aria-label={`${pending} 项待办`}>{pending}</span>}
          </button>
        ))}
      </nav>
      <button type="button" className="profile-shortcut" disabled={!ready}
        onClick={() => void setCurrentTab('profile')} aria-label="打开个人资料">
        <span className="profile-emoji">{userProfile?.avatar || '👤'}</span>
        <span className="profile-name">
          <strong>{nickname}</strong>
          {userProfile?.profession && <small>{userProfile.profession}</small>}
        </span>
      </button>
    </aside>
  );
};
