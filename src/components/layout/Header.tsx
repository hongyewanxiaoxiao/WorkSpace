import React, { useEffect, useState } from 'react';
import { CalendarDays, Plus, Search } from 'lucide-react';
import { useWorkbench } from '../../contexts/WorkbenchContext';
import { getTodayBannerInfo } from '../../lib/lunar';

export const Header: React.FC = () => {
  const { currentTab, openSearch, setQuickCaptureOpen, ready } = useWorkbench();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(timer);
  }, []);
  const { solarDate, dayOfWeek, lunarDate } = getTodayBannerInfo(now);
  const time = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });

  return (
    <header className="app-header">
      <div className="header-date">
        <CalendarDays size={17} />
        <span>{solarDate} {dayOfWeek}</span>
        <span className="header-lunar">{lunarDate.split(' (')[0]}</span>
        <span className="header-time">{time}</span>
      </div>
      <div className="header-actions">
        {currentTab !== 'dashboard' && (
          <button type="button" className="button header-search" onClick={() => openSearch()} disabled={!ready}>
            <Search size={16} /><span>搜索工作台</span><kbd>Ctrl K</kbd>
          </button>
        )}
        <button type="button" className="button primary" disabled={!ready} onClick={() => setQuickCaptureOpen(true)}>
          <Plus size={17} /><span>快速记录</span>
        </button>
      </div>
    </header>
  );
};
