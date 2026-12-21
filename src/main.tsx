import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './app/App';
import { ErrorBoundary } from './app/ErrorBoundary';
import './styles.css';

// Когда новый service worker забирает управление, перезагружаем страницу один раз —
// иначе после обновления приложения остаётся старая версия из кэша PWA.
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    window.location.reload();
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  // Верхний перехватчик: ошибка в шапке, меню или модальном окне не должна давать белый экран.
  <React.StrictMode><ErrorBoundary resetKey="app"><App /></ErrorBoundary></React.StrictMode>
);
