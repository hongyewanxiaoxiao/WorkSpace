import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/globals.css';

async function render() {
  const root = document.getElementById('root') as HTMLElement;
  if (!window.electronAPI && window.chrome?.webview) {
    try {
      const { initializeWebView } = await import('./desktop/webview2');
      await initializeWebView();
    } catch (error) {
      root.textContent = `无法打开工作台：${error instanceof Error ? error.message : String(error)}`;
      return;
    }
  }
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void render();
