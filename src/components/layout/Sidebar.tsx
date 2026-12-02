import React from 'react';
import { Bot, CalendarHeart, ClipboardList, LayoutGrid, NotebookPen, PanelTop, Settings, UserRound } from 'lucide-react';
import { useWorkbench } from '../../contexts/WorkbenchContext';

const navigation = [
  { id: 'dashboard', label: '今日总览', icon: LayoutGrid },
  { id: 'tasks', label: '任务与项目', icon: ClipboardList },
  { id: 'notes', label: '随手记', icon: NotebookPen },
  { id: 'family', label: '家人与纪念日', icon: CalendarHeart },
  { id: 'ai-console', label: 'AI 控制台', icon: Bot },
  { id: 'profile', label: '个人资料', icon: UserRound },
  { id: 'settings', label: '设置与备份', icon: Settings },
] as const;

export const Sidebar: React.FC = () => {
  const { currentTab, setCurrentTab, tasks, today, userProfile, ready } = useWorkbench();
  const pending = tasks.filter(task =>
    !task.is_deleted && !task.is_archived && task.status !== 'completed' && task.plan_date && task.plan_date <= today,
  ).length;
  const nickname = userProfile?.nickname || '工作台主人';

  return (
    <aside className="app-sidebar">
      <div className="app-brand">
        <div className="app-brand-icon" aria-hidden="true"><PanelTop size={22} strokeWidth={1.8} /></div>
        <h1>我的工作台</h1>
      </div>
      <nav aria-label="工作台导航">
        {navigation.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" className="nav-button" disabled={!ready}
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
