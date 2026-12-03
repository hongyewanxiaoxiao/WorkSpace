import React, { useEffect, useRef } from 'react';
import { Lenses } from '../../appearance/Lenses';
import { Motion } from '../../appearance/Motion';
import { Wallpaper } from '../../appearance/Wallpaper';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { GlobalSearchModal } from '../search/GlobalSearchModal';
import { QuickCaptureModal } from '../quick-capture/QuickCaptureModal';
import { useWorkbench } from '../../contexts/WorkbenchContext';

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { settings, currentTab, ready } = useWorkbench();
  const main = useRef<HTMLElement>(null);
  useEffect(() => { if (main.current) main.current.scrollTop = 0; }, [currentTab]);

  return (
    <div className="app-shell" data-accent={settings?.accent_color ?? 'blue'} data-font={settings?.font_size ?? 'medium'}>
      <Wallpaper /><Lenses/><Motion/>
      <a className="skip-content" href="#main-content">跳至主内容</a>
      <Sidebar />
      <div className="app-content">
        <Header />
        <main className="app-main" ref={main} id="main-content" tabIndex={-1}>
          {ready ? <div className="page-transition" key={currentTab}>{children}</div> : <p className="app-loading" role="status">正在打开工作台…</p>}
        </main>
      </div>
      <GlobalSearchModal />
      <QuickCaptureModal />
    </div>
  );
}
