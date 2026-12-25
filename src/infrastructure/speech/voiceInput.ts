/** Голосовой ввод замечаний через Web Speech API (SpeechRecognition / webkitSpeechRecognition). */

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

interface SpeechRecognitionCtor {
  new (): SpeechRecognitionLike;
}

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export function isVoiceInputSupported(): boolean {
  return getSpeechCtor() !== null;
}

export function voiceErrorMessage(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Разрешите доступ к микрофону в настройках браузера и повторите попытку.';
    case 'no-speech':
      return 'Речь не распознана — попробуйте ещё раз ближе к микрофону.';
    case 'audio-capture':
      return 'Микрофон не найден или занят другим приложением.';
    case 'network':
      return 'Для распознавания речи нужна сеть (встроенный сервис браузера).';
    case 'aborted':
      return 'Голосовой ввод остановлен.';
    default:
      return 'Не удалось распознать речь. Попробуйте ещё раз.';
  }
}

export interface VoiceInputCallbacks {
  onResult: (text: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}

export interface VoiceInputSession {
  stop: () => void;
}

/** Запускает однократное распознавание русской речи; возвращает null, если API недоступен. */
export function startVoiceInput(callbacks: VoiceInputCallbacks, options?: { lang?: string }): VoiceInputSession | null {
  const Ctor = getSpeechCtor();
  if (!Ctor) {
    callbacks.onError?.('Голосовой ввод не поддерживается этим браузером. Введите текст вручную.');
    return null;
  }
  let recognition: SpeechRecognitionLike;
  try {
    recognition = new Ctor();
  } catch {
    callbacks.onError?.('Не удалось запустить голосовой ввод.');
    return null;
  }
  recognition.lang = options?.lang ?? 'ru-RU';
  recognition.interimResults = false;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;
  recognition.onresult = event => {
    const parts: string[] = [];
    for (let i = 0; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (result && result[0]?.transcript) parts.push(result[0].transcript.trim());
    }
    const text = parts.join(' ').trim();
    if (text) callbacks.onResult(text);
  };
  recognition.onerror = event => {
    callbacks.onError?.(voiceErrorMessage(String(event.error ?? '')));
  };
  recognition.onend = () => {
    callbacks.onEnd?.();
  };
  try {
    recognition.start();
  } catch {
    callbacks.onError?.('Не удалось запустить голосовой ввод.');
    return null;
  }
  return {
    stop: () => {
      try {
        recognition.stop();
      } catch {
        // распознавание уже остановлено
      }
    },
  };
}
