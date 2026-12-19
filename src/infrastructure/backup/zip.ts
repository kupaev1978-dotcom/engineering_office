const encoder = new TextEncoder();
const decoder = new TextDecoder();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function write16(view: DataView, offset: number, value: number) { view.setUint16(offset, value, true); }
function write32(view: DataView, offset: number, value: number) { view.setUint32(offset, value >>> 0, true); }
function read16(view: DataView, offset: number) { return view.getUint16(offset, true); }
function read32(view: DataView, offset: number) { return view.getUint32(offset, true); }

export interface ZipEntry { path: string; data: Uint8Array; }

/** Creates a standards-compliant ZIP using STORE (no compression), avoiding runtime dependencies. */
export function createZip(entries: ZipEntry[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    if (!entry.path || entry.path.startsWith('/') || entry.path.split('/').includes('..')) throw new Error('Недопустимый путь файла резервной копии.');
    const name = encoder.encode(entry.path);
    const data = entry.data;
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length + data.length);
    const lv = new DataView(local.buffer);
    write32(lv, 0, 0x04034b50); write16(lv, 4, 20); write16(lv, 6, 0x0800);
    write16(lv, 8, 0); write16(lv, 10, 0); write16(lv, 12, 0x21);
    write32(lv, 14, crc); write32(lv, 18, data.length); write32(lv, 22, data.length);
    write16(lv, 26, name.length); write16(lv, 28, 0);
    local.set(name, 30); local.set(data, 30 + name.length);
    localParts.push(local);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    write32(cv, 0, 0x02014b50); write16(cv, 4, 20); write16(cv, 6, 20);
    write16(cv, 8, 0x0800); write16(cv, 10, 0); write16(cv, 12, 0); write16(cv, 14, 0x21);
    write32(cv, 16, crc); write32(cv, 20, data.length); write32(cv, 24, data.length);
    write16(cv, 28, name.length); write16(cv, 30, 0); write16(cv, 32, 0);
    write16(cv, 34, 0); write16(cv, 36, 0); write32(cv, 38, 0); write32(cv, 42, offset);
    central.set(name, 46); centralParts.push(central);
    offset += local.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  write32(ev, 0, 0x06054b50); write16(ev, 4, 0); write16(ev, 6, 0);
  write16(ev, 8, entries.length); write16(ev, 10, entries.length);
  write32(ev, 12, centralSize); write32(ev, 16, offset); write16(ev, 20, 0);
  const total = offset + centralSize + end.length;
  const output = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, end]) { output.set(part, cursor); cursor += part.length; }
  return output;
}

export function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let endOffset = -1;
  const min = Math.max(0, bytes.length - 22 - 65535);
  for (let i = bytes.length - 22; i >= min; i--) if (read32(view, i) === 0x06054b50) { endOffset = i; break; }
  if (endOffset < 0) throw new Error('Архив ZIP повреждён: не найдена центральная директория.');
  const count = read16(view, endOffset + 10);
  let cursor = read32(view, endOffset + 16);
  const result = new Map<string, Uint8Array>();
  for (let index = 0; index < count; index++) {
    if (read32(view, cursor) !== 0x02014b50) throw new Error('Архив ZIP повреждён: неверная запись файла.');
    const method = read16(view, cursor + 10);
    if (method !== 0) throw new Error('Поддерживаются только ZIP-архивы без сжатия, созданные приложением.');
    const crc = read32(view, cursor + 16);
    const size = read32(view, cursor + 24);
    const nameLength = read16(view, cursor + 28);
    const extraLength = read16(view, cursor + 30);
    const commentLength = read16(view, cursor + 32);
    const localOffset = read32(view, cursor + 42);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (!name || name.startsWith('/') || name.split('/').includes('..') || result.has(name)) throw new Error('Архив содержит недопустимые или повторяющиеся пути.');
    if (read32(view, localOffset) !== 0x04034b50) throw new Error('Архив ZIP повреждён: неверный заголовок файла.');
    const localNameLength = read16(view, localOffset + 26);
    const localExtraLength = read16(view, localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = bytes.slice(dataStart, dataStart + size);
    if (data.length !== size || crc32(data) !== crc) throw new Error(`Контрольная сумма файла «${name}» не совпадает.`);
    result.set(name, data);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return result;
}

export const utf8 = { encode: (value: string) => encoder.encode(value), decode: (value: Uint8Array) => decoder.decode(value) };
