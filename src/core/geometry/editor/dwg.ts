/** Распознавание и конвертация бинарного DWG через внешний HTTP-конвертер (DWG → DXF). */

export interface DwgVersionInfo {
  code: string;
  label: string;
  year: number | null;
}

const DWG_VERSIONS: Record<string, DwgVersionInfo> = {
  AC1009: { code: 'AC1009', label: 'R11/R12', year: 1992 },
  AC1012: { code: 'AC1012', label: 'R13', year: 1994 },
  AC1014: { code: 'AC1014', label: 'R14', year: 1997 },
  AC1015: { code: 'AC1015', label: 'AutoCAD 2000', year: 2000 },
  AC1018: { code: 'AC1018', label: 'AutoCAD 2004', year: 2004 },
  AC1021: { code: 'AC1021', label: 'AutoCAD 2007', year: 2007 },
  AC1024: { code: 'AC1024', label: 'AutoCAD 2010', year: 2010 },
  AC1027: { code: 'AC1027', label: 'AutoCAD 2013', year: 2013 },
  AC1032: { code: 'AC1032', label: 'AutoCAD 2018', year: 2018 },
};

/** Версия бинарного DWG по шестибайтовому заголовку AC10xx. */
export function detectDwgVersion(bytes: Uint8Array): DwgVersionInfo | null {
  if (bytes.length < 6) return null;
  let code = '';
  for (let i = 0; i < 6; i += 1) code += String.fromCharCode(bytes[i]);
  if (!/^AC\d{4}$/.test(code)) return null;
  return DWG_VERSIONS[code] ?? { code, label: `версия ${code}`, year: null };
}

export function isDwgFile(fileName: string, bytes: Uint8Array): boolean {
  return fileName.toLowerCase().endsWith('.dwg') || detectDwgVersion(bytes) !== null;
}

export function dwgConverterInstructions(): string[] {
  return [
    'Бинарный DWG не разбирается на телефоне напрямую — используется конвертер DWG → DXF.',
    'Вариант 1: на компьютере пересохраните DWG в DXF (ODA File Converter, AutoCAD «Сохранить как DXF», LibreCAD, nanoCAD) и загрузите полученный DXF — слои, блоки и размеры будут разобраны полностью.',
    'Вариант 2: укажите URL HTTP-конвертера. Приложение отправит DWG методом POST (Content-Type: application/acad) и ожидает в ответ DXF-текст (или JSON с полем dxf/text/content).',
    'Полученный DXF сохраняется отдельной схемой .dxf и разбирается так же, как загруженный вручную; исходный DWG остаётся в комплекте.',
  ];
}

export function extractDxfFromConverterResponse(responseText: string): string {
  const trimmed = responseText.trim();
  if (!trimmed) throw new Error('Конвертер вернул пустой ответ.');
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const candidate = parsed.dxf ?? parsed.content ?? parsed.text;
      if (typeof candidate === 'string' && candidate.includes('SECTION')) return candidate;
    } catch {
      // не JSON — пробуем как текст DXF
    }
  }
  if (!trimmed.toUpperCase().includes('SECTION')) {
    throw new Error('Ответ конвертера не похож на DXF: в тексте нет секции SECTION.');
  }
  return trimmed;
}

export async function convertDwgToDxf(args: {
  fileName: string;
  bytes: Uint8Array;
  endpointUrl: string;
  token?: string;
  timeoutMs?: number;
}): Promise<{ dxfText: string; warnings: string[] }> {
  const endpoint = args.endpointUrl.trim();
  if (!/^https?:\/\//i.test(endpoint)) {
    throw new Error('Укажите URL конвертера DWG → DXF, начинающийся с https://');
  }
  const warnings: string[] = [];
  if (!/^https:\/\//i.test(endpoint)) {
    warnings.push('Конвертер указан по http:// — на HTTPS-странице запрос может блокироваться браузером.');
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = Math.max(1000, args.timeoutMs ?? 60_000);
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : null;
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/acad',
      Accept: 'application/dxf, text/plain, application/json',
      'X-File-Name': args.fileName,
    };
    if (args.token?.trim()) headers.Authorization = `Bearer ${args.token.trim()}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: args.bytes,
      signal: controller?.signal,
    });
    if (!response.ok) {
      throw new Error(`Конвертер вернул ошибку HTTP ${response.status}.`);
    }
    const text = await response.text();
    return { dxfText: extractDxfFromConverterResponse(text), warnings };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`Конвертер не ответил за ${Math.round(timeout / 1000)} с.`);
    }
    throw error instanceof Error ? error : new Error('Не удалось конвертировать DWG.');
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}
