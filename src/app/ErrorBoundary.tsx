import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Изменение ключа (например, при переходе на другой раздел) сбрасывает ошибку. */
  resetKey?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** Не даёт ошибке одного экрана уронить всё приложение в белый экран. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Ошибка раздела интерфейса', error, info);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="surface-card storage-error" role="alert">
        <b>Раздел не удалось отобразить</b>
        <p>{this.state.error.message || 'Непредвиденная ошибка интерфейса.'}</p>
        <button className="secondary-button" onClick={() => this.setState({ error: null })}>Повторить</button>
      </div>
    );
  }
}
