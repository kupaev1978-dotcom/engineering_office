import { utf8 } from '../../infrastructure/backup/zip';

/** Лист книги Excel, прочитанный для импорта: имя листа и строки текстовых значений. */
export interface XlsxSheetData {
  name: string;
  rows: string[][];
}

function decodeXml(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function attrValue(attrs: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\s)${escaped}="([^"]*)"`).exec(attrs);
  return match ? decodeXml(match[1]) : '';
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const Ctor = (globalThis as unknown as {
    DecompressionStream?: new (format: string) => ReadableWritablePair<Uint8Array, Uint8Array>;
  }).DecompressionStream;
  if (!Ctor) throw new Error('Не удалось распаковать файл Excel: браузер не поддерживает чтение сжатых xlsx.');
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(data);
      controller.close();
    },
  });
  const reader = source.pipeThrough(new Ctor('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.length;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Читает записи ZIP-архива .xlsx: без сжатия (STORE) и стандартное сжатие Deflate. */
async function extractXlsxEntries(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let endOffset = -1;
  const min = Math.max(0, bytes.length - 22 - 65535);
  for (let i = bytes.length - 22; i >= min; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      endOffset = i;
      break;
    }
  }
  if (endOffset < 0) throw new Error('Файл не похож на книгу Excel (.xlsx): архив повреждён.');
  const count = view.getUint16(endOffset + 10, true);
  let cursor = view.getUint32(endOffset + 16, true);
  const entries = new Map<string, Uint8Array>();
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error('Архив Excel повреждён: неверная запись центральной директории.');
    }
    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = utf8.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error('Архив Excel повреждён: неверный локальный заголовок файла.');
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const raw = bytes.subarray(dataStart, dataStart + compSize);
    if (raw.length !== compSize) throw new Error(`Архив Excel повреждён: файл «${name}» обрезан.`);
    let data: Uint8Array;
    if (method === 0) data = raw;
    else if (method === 8) data = await inflateRaw(raw);
    else throw new Error(`Архив Excel использует неподдерживаемый метод сжатия ${method}.`);
    entries.set(name, data);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function readXml(entries: Map<string, Uint8Array>, path: string): string {
  const data = entries.get(path);
  return data ? utf8.decode(data) : '';
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let si: RegExpExecArray | null;
  while ((si = siRe.exec(xml))) {
    let text = '';
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let t: RegExpExecArray | null;
    while ((t = tRe.exec(si[1]))) text += decodeXml(t[1]);
    out.push(text);
  }
  return out;
}

function refToColIndex(ref: string): number {
  let value = 0;
  let seen = 0;
  for (const ch of ref) {
    const upper = ch.toUpperCase();
    if (upper < 'A' || upper > 'Z') break;
    value = value * 26 + (upper.charCodeAt(0) - 64);
    seen += 1;
  }
  return seen > 0 ? Math.max(0, value - 1) : 0;
}

function parseWorksheet(xml: string, sharedStrings: readonly string[]): string[][] {
  const rows: string[][] = [];
  const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(xml))) {
    const rowAttrs = rowMatch[1];
    const rowInner = rowMatch[2] ?? '';
    const cells: string[] = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRe.exec(rowInner))) {
      const cellAttrs = cellMatch[1];
      const cellInner = cellMatch[2] ?? '';
      const ref = attrValue(cellAttrs, 'r');
      const type = attrValue(cellAttrs, 't');
      let value = '';
      if (type === 'inlineStr') {
        const isMatch = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(cellInner);
        const content = isMatch ? isMatch[1] : cellInner;
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let t: RegExpExecArray | null;
        while ((t = tRe.exec(content))) value += decodeXml(t[1]);
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cellInner);
        const raw = vMatch ? decodeXml(vMatch[1]) : '';
        if (type === 's') {
          const idx = Number(raw);
          value = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
        } else if (type === 'b') {
          value = raw === '1' ? 'ИСТИНА' : 'ЛОЖЬ';
        } else {
          value = raw;
        }
      }
      const col = ref ? refToColIndex(ref) : cells.length;
      while (cells.length < col) cells.push('');
      cells[col] = value;
    }
    const rowNumber = Number(attrValue(rowAttrs, 'r'));
    const target = Number.isInteger(rowNumber) && rowNumber > 0 ? rowNumber - 1 : rows.length;
    while (rows.length < target) rows.push([]);
    rows[target] = cells;
  }
  return rows;
}

function resolveTarget(target: string): string {
  let path = target.replace(/\\/g, '/').trim();
  if (path.startsWith('/')) path = path.slice(1);
  else if (!path.startsWith('xl/')) path = `xl/${path.replace(/^\.\//, '')}`;
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

interface SheetRef {
  name: string;
  target: string;
}

function locateSheets(entries: Map<string, Uint8Array>): SheetRef[] {
  const workbookXml = readXml(entries, 'xl/workbook.xml');
  if (!workbookXml) {
    const fallback = [...entries.keys()]
      .filter(path => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))
      .sort((a, b) => Number(a.replace(/\D+/g, '')) - Number(b.replace(/\D+/g, '')))
      .map((path, index) => ({ name: `Лист ${index + 1}`, target: path }));
    if (fallback.length === 0) throw new Error('Файл не похож на книгу Excel (.xlsx): не найдены листы.');
    return fallback;
  }

  const relsXml = readXml(entries, 'xl/_rels/workbook.xml.rels');
  const relMap = new Map<string, string>();
  const relRe = /<Relationship\b([^>]*?)\/?>/g;
  let rel: RegExpExecArray | null;
  while ((rel = relRe.exec(relsXml))) {
    const id = attrValue(rel[1], 'Id');
    const target = attrValue(rel[1], 'Target');
    if (id && target) relMap.set(id, resolveTarget(target));
  }

  const refs: SheetRef[] = [];
  const sheetRe = /<sheet\b([^>]*?)\/?>/g;
  let sheet: RegExpExecArray | null;
  while ((sheet = sheetRe.exec(workbookXml))) {
    const attrs = sheet[1];
    const name = attrValue(attrs, 'name') || `Лист ${refs.length + 1}`;
    const rid = attrValue(attrs, 'r:id') || attrValue(attrs, 'id');
    const target = (rid && relMap.get(rid)) || `xl/worksheets/sheet${refs.length + 1}.xml`;
    if (entries.has(target)) refs.push({ name, target });
  }
  if (refs.length === 0) throw new Error('В книге Excel не найдено ни одного листа с данными.');
  return refs;
}

/**
 * Читает книгу Excel (.xlsx) без внешних библиотек: строковые ячейки (inline/shared strings),
 * числа, формулы с кэшированным значением и булевы значения. Сжатые записи распаковываются
 * через встроенный DecompressionStream браузера.
 */
export async function readXlsxWorkbook(bytes: Uint8Array): Promise<XlsxSheetData[]> {
  const entries = await extractXlsxEntries(bytes);
  const sharedStrings = parseSharedStrings(readXml(entries, 'xl/sharedStrings.xml'));
  return locateSheets(entries).map(ref => ({
    name: ref.name,
    rows: parseWorksheet(readXml(entries, ref.target), sharedStrings),
  }));
}
