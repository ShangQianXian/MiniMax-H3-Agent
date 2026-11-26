import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './layout/AppShell.tsx';
import './styles/index.css';

const container = document.getElementById('root');
if (!container) throw new Error('找不到 #root 容器。');

createRoot(container, {
  onUncaughtError(error, info) {
    console.error('工作区渲染失败', error, info.componentStack);
    const status = document.getElementById('startup-status');
    if (status) status.textContent = '工作区显示失败，请重试。';
  },
}).render(
  <StrictMode>
    <AppShell />
  </StrictMode>,
);
