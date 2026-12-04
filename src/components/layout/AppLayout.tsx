import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { useAppearance } from '../../appearance/Appearance';
import { Lenses } from '../../appearance/Lenses';
import { Motion } from '../../appearance/Motion';
import { Wallpaper } from '../../appearance/Wallpaper';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { GlobalSearchModal } from '../search/GlobalSearchModal';
import { QuickCaptureModal } from '../quick-capture/QuickCaptureModal';
import { useWorkbench } from '../../contexts/WorkbenchContext';

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { currentTab, ready } = useWorkbench();
  const { options } = useAppearance();
  const shell = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  useEffect(() => { if (main.current) main.current.scrollTop = 0; }, [currentTab]);
  useLayoutEffect(() => {
    const setTitleBarColors = window.electronAPI?.system.setTitleBarColors;
    const element = shell.current;
    if (!setTitleBarColors || !element) return;

    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;

    const root = document.documentElement;
    let applied = '';
    const sync = () => {
      const style = getComputedStyle(element);
      const background = style.getPropertyValue('--title-bar-background').trim();
      const text = style.getPropertyValue('--text').trim();
      const dark = root.dataset.theme === 'dark';
      const next = `${background}/${text}/${dark}`;
      if (!background || !text || next === applied) return;
      applied = next;
      // Resolve the renderer's CSS colors, including a wallpaper accent, to opaque sRGB.
      context.fillStyle = background;
      context.fillRect(0, 0, 1, 1);
      context.fillStyle = text;
      context.fillRect(1, 0, 1, 1);
      const pixels = context.getImageData(0, 0, 2, 1).data;
      const rgb = (offset: number) => (pixels[offset] << 16) | (pixels[offset + 1] << 8) | pixels[offset + 2];
      void setTitleBarColors(rgb(0), rgb(4), dark).catch(error => console.error(error));
    };
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributeFilter: ['data-theme', 'style'] });
    observer.observe(element, { attributeFilter: ['data-accent'] });
    sync();
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={shell} className="app-shell" data-accent={options.accent_color} data-font={options.font_size}>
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
