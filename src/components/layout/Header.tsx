import React, { useMemo, useState } from 'react';
import { CalendarDays, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { useWorkbench } from '../../contexts/WorkbenchContext';
import { AppearanceControls } from '../../appearance/Appearance';
import { Dialog } from '../common/Dialog';
import { useClock } from '../../lib/useClock';
import { getTodayBannerInfo } from '../../lib/lunar';

export const Header: React.FC = () => {
  const { currentTab, today, openSearch, setQuickCaptureOpen, ready } = useWorkbench();
  const [appearance,setAppearance] = useState(false);
  const now = new Date(useClock(60_000));
  const { solarDate, dayOfWeek, lunarDate } = useMemo(() => getTodayBannerInfo(new Date(today + 'T12:00:00')), [today]);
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
        <button type="button" className="button appearance-trigger" aria-label="快捷外观" aria-haspopup="dialog" aria-expanded={appearance}
          disabled={!ready} onClick={()=>setAppearance(true)}><SlidersHorizontal size={17}/><span>外观</span></button>
        <button type="button" className="button primary" disabled={!ready} onClick={() => setQuickCaptureOpen(true)}>
          <Plus size={17} /><span>快速记录</span>
        </button>
      </div>
      {appearance&&<Dialog title="快捷外观" onClose={()=>setAppearance(false)} className="appearance-popover">
        <div className="section-heading"><h3>快捷外观</h3><button type="button" className="icon-button" aria-label="关闭外观" onClick={()=>setAppearance(false)}><X size={17}/></button></div>
        <AppearanceControls/></Dialog>}
    </header>
  );
};
