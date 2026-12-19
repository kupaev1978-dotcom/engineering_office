if ('serviceWorker' in navigator) {
  // Захватываем скрипт синхронно: document.currentScript недоступен внутри load-колбэка
  const script = document.currentScript;
  const base = new URL('./', script ? script.src : window.location.href).pathname;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(base + 'sw.js', { scope: base });
  });
}