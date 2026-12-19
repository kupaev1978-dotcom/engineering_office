import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Изменение ключа (например, при переходе на другой раздел) сбрасывает ошибку. */
  resetKey?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

const CHUNK_RELOAD_GUARD = 'eo-chunk-reload-guard';

/** Ошибка загрузки ленивого чанка (обычно после обновления приложения на сайте). */
function isChunkLoadError(error: Error): boolean {
  const text = `${error.name} ${error.message}`;
  return /importing a module script failed|failed to fetch dynamically imported module|error loading dynamically imported module|chunkloaderror/i.test(text);
}

/** Не даёт ошибке одного экрана уронить всё приложение в белый экран. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidMount() {
    if (!this.state.error) {
      try { window.sessionStorage.removeItem(CHUNK_RELOAD_GUARD); } catch { /* ignore */ }
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Ошибка раздела интерфейса', error, info);
    if (!isChunkLoadError(error)) return;
    // Старая страница ссылается на чанк, которого уже нет после обновления —
    // один раз перезагружаем страницу, чтобы подтянуть свежую сборку.
    try {
      if (window.sessionStorage.getItem(CHUNK_RELOAD_GUARD)) return;
      window.sessionStorage.setItem(CHUNK_RELOAD_GUARD, '1');
      window.location.reload();
    } catch { /* ignore */ }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
    if (!this.state.error) {
      try { window.sessionStorage.removeItem(CHUNK_RELOAD_GUARD); } catch { /* ignore */ }
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    const chunkError = isChunkLoadError(this.state.error);
    return (
      <div className="surface-card storage-error" role="alert">
        <b>Раздел не удалось отобразить</b>
        <p>{this.state.error.message || 'Непредвиденная ошибка интерфейса.'}</p>
        {chunkError
          ? <button className="secondary-button" onClick={() => window.location.reload()}>Перезагрузить страницу</button>
          : <button className="secondary-button" onClick={() => this.setState({ error: null })}>Повторить</button>}
      </div>
    );
  }
}
