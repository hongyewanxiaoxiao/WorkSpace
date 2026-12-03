import React from 'react';
import ReactDOM from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { AppSettings } from './types';
import { App } from './App';
import './styles/globals.css';
import './styles/glass.css';
import './styles/ledger.css';
import './styles/optics.css';

async function render() {
  const root = document.getElementById('root') as HTMLElement;
  let reveal: (() => Promise<void>) | undefined;
  if (!window.electronAPI && window.chrome?.webview) {
    try {
      const { initializeWebView } = await import('./desktop/webview2');
      reveal = await initializeWebView();
    } catch (error) {
      root.textContent = `无法打开工作台：${error instanceof Error ? error.message : String(error)}`;
      return;
    }
  }
  let initial: AppSettings | null = null;
  if (window.electronAPI) {
    try { initial = await window.electronAPI.settings.get(); }
    catch (error) { console.error('初始设置读取失败，将在工作台中重试',error); }
  }
  if (initial) {
    const dark = initial.theme === 'dark' || (initial.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  }
  const appRoot = ReactDOM.createRoot(root);
  flushSync(()=>appRoot.render(<React.StrictMode><App initialSettings={initial}/></React.StrictMode>));
  await reveal?.();
}

void render();
