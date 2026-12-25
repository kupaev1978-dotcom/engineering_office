/** Распознавание текста паспорта: встроенный TextDetector (если есть) или HTTP OCR-сервис. */

interface TextDetectorResultLike {
  rawValue?: string;
}

interface TextDetectorLike {
  detect(image: ImageBitmapSource | Blob | HTMLImageElement): Promise<TextDetectorResultLike[]>;
}

interface TextDetectorCtor {
  new (): TextDetectorLike;
}

function extractJsonText(value: unknown, depth = 0): string {
  if (depth > 6 || value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value.map(item => extractJsonText(item, depth + 1)).filter(Boolean).join('\n');
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['ParsedText', 'ParsedResults', 'fullTextAnnotation', 'text', 'ocr_text', 'result', 'data', 'description']) {
      if (key in record) {
        const found = extractJsonText(record[key], depth + 1);
        if (found.trim()) return found;
      }
    }
    if (Array.isArray(record.responses)) {
      return extractJsonText(record.responses, depth + 1);
    }
  }
  return '';
}

/** Извлекает текст из ответа OCR-сервиса: обычный текст, JSON {text}, OCR.space ParsedResults, Google Vision responses. */
export function extractTextFromOcrResponse(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('OCR-сервис вернул пустой ответ.');
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
    const text = extractJsonText(parsed).trim();
    if (text) return text;
    throw new Error('В ответе OCR-сервиса не найдено текста распознавания.');
  }
  return trimmed;
}

async function recognizeOnDevice(file: File): Promise<string | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  const Ctor = (globalThis as unknown as { TextDetector?: TextDetectorCtor }).TextDetector;
  if (!Ctor) return null;
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('Не удалось открыть изображение.'));
      element.src = url;
    });
    const detector = new Ctor();
    const results = await detector.detect(image);
    return results.map(item => item.rawValue ?? '').join('\n').trim();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface RecognizePassportArgs {
  file: File;
  endpointUrl?: string;
  token?: string;
  timeoutMs?: number;
}

export async function recognizePassportText(args: RecognizePassportArgs): Promise<{
  text: string;
  source: 'native' | 'endpoint';
  warnings: string[];
}> {
  const warnings: string[] = [];
  let nativeText: string | null = null;
  try {
    nativeText = await recognizeOnDevice(args.file);
  } catch {
    nativeText = null;
  }
  if (nativeText && nativeText.trim().length >= 10) {
    return { text: nativeText.trim(), source: 'native', warnings };
  }
  if (nativeText && nativeText.trim()) {
    warnings.push('Встроенный OCR вернул слишком короткий текст — проверьте распознавание или используйте OCR-сервис.');
    return { text: nativeText.trim(), source: 'native', warnings };
  }

  const endpoint = (args.endpointUrl ?? '').trim();
  if (!endpoint) {
    throw new Error('Встроенный OCR на этом устройстве недоступен. Скопируйте текст паспорта через «Живой текст» iPhone и вставьте его в поле ниже либо укажите URL OCR-сервиса.');
  }
  if (!/^https?:\/\//i.test(endpoint)) {
    throw new Error('URL OCR-сервиса должен начинаться с https://');
  }
  if (!/^https:\/\//i.test(endpoint)) {
    warnings.push('OCR-сервис указан по http:// — на HTTPS-странице запрос может блокироваться браузером.');
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = Math.max(1000, args.timeoutMs ?? 45_000);
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : null;
  try {
    const bytes = new Uint8Array(await args.file.arrayBuffer());
    const headers: Record<string, string> = {
      'Content-Type': args.file.type || 'application/octet-stream',
      Accept: 'application/json, text/plain',
      'X-File-Name': encodeURIComponent(args.file.name),
    };
    if (args.token?.trim()) headers.Authorization = `Bearer ${args.token.trim()}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: bytes,
      signal: controller?.signal,
    });
    if (!response.ok) throw new Error(`OCR-сервис вернул ошибку HTTP ${response.status}.`);
    const raw = await response.text();
    const text = extractTextFromOcrResponse(raw).trim();
    if (!text) throw new Error('OCR-сервис вернул пустой текст.');
    return { text, source: 'endpoint', warnings };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`OCR-сервис не ответил за ${Math.round(timeout / 1000)} с.`);
    }
    throw error instanceof Error ? error : new Error('Не удалось распознать текст паспорта.');
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}
