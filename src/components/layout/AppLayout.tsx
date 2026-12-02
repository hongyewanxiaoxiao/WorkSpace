import React, { useEffect, useRef } from 'react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { GlobalSearchModal } from '../search/GlobalSearchModal';
import { QuickCaptureModal } from '../quick-capture/QuickCaptureModal';
import { ToastContainer } from '../common/Toast';
import { useWorkbench } from '../../contexts/WorkbenchContext';

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { settings, currentTab, ready } = useWorkbench();
  const main = useRef<HTMLElement>(null);
  useEffect(() => { if (main.current) main.current.scrollTop = 0; }, [currentTab]);

  return (
    <div className="app-shell" data-accent={settings?.accent_color ?? 'blue'} data-font={settings?.font_size ?? 'medium'}>
      <Sidebar />
      <div className="app-content">
        <Header />
        <main className="app-main" ref={main} id="main-content">
          {ready ? children : <p className="app-loading" role="status">正在打开工作台…</p>}
        </main>
      </div>
      <GlobalSearchModal />
      <QuickCaptureModal />
      <ToastContainer />
    </div>
  );
}
