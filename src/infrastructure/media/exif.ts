export interface JpegExifInfo {
  /** Время съёмки (ISO), если оно записано в EXIF. */
  capturedAt?: string;
  /** Координаты точки съёмки из GPS-блока EXIF. */
  geo?: { lat: number; lon: number };
}

const TIFF_TYPE_SIZES: Record<number, number> = {
  1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8,
};

interface IfdEntry {
  tag: number;
  type: number;
  count: number;
  valueOffset: number;
  totalSize: number;
}

function parseExifDate(value: string): string | undefined {
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value.trim());
  if (!match) return undefined;
  const date = new Date(
    Number(match[1]), Number(match[2]) - 1, Number(match[3]),
    Number(match[4]), Number(match[5]), Number(match[6]),
  );
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function parseJpegExif(bytes: Uint8Array): JpegExifInfo {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return {};
  let pos = 2;
  let tiffStart = -1;
  let tiffEnd = -1;
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) break;
    const marker = bytes[pos + 1];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }
    const length = (bytes[pos + 2] << 8) | bytes[pos + 3];
    if (length < 2 || pos + 2 + length > bytes.length) break;
    if (marker === 0xe1 && length >= 8) {
      const segStart = pos + 4;
      const isExif = bytes[segStart] === 0x45 && bytes[segStart + 1] === 0x78 && bytes[segStart + 2] === 0x69
        && bytes[segStart + 3] === 0x66 && bytes[segStart + 4] === 0 && bytes[segStart + 5] === 0;
      if (isExif) {
        tiffStart = segStart + 6;
        tiffEnd = pos + 2 + length;
        break;
      }
    }
    pos += 2 + length;
  }
  if (tiffStart < 0 || tiffEnd <= tiffStart + 8) return {};

  const little = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
  const big = bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d;
  if (!little && !big) return {};

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readU16 = (offset: number) => view.getUint16(offset, little);
  const readU32 = (offset: number) => view.getUint32(offset, little);
  const readU8 = (offset: number) => view.getUint8(offset);
  if (readU16(tiffStart + 2) !== 42) return {};
  const ifd0Offset = tiffStart + readU32(tiffStart + 4);
  if (ifd0Offset < tiffStart || ifd0Offset + 2 > tiffEnd) return {};

  const readIfd = (offset: number): Map<number, IfdEntry> => {
    const entries = new Map<number, IfdEntry>();
    if (offset < tiffStart || offset + 2 > tiffEnd) return entries;
    const count = readU16(offset);
    for (let i = 0; i < count; i += 1) {
      const entryPos = offset + 2 + i * 12;
      if (entryPos + 12 > tiffEnd) break;
      const tag = readU16(entryPos);
      const type = readU16(entryPos + 2);
      const valueCount = readU32(entryPos + 4);
      const size = TIFF_TYPE_SIZES[type] ?? 1;
      const totalSize = size * valueCount;
      const valueOffset = totalSize <= 4 ? entryPos + 8 : tiffStart + readU32(entryPos + 8);
      if (valueOffset < tiffStart || valueOffset + Math.min(totalSize, 4) > tiffEnd) continue;
      entries.set(tag, { tag, type, count: valueCount, valueOffset, totalSize });
    }
    return entries;
  };
  const readString = (entry: IfdEntry | undefined): string => {
    if (!entry || entry.type !== 2) return '';
    const limit = Math.min(entry.totalSize, tiffEnd - entry.valueOffset);
    let out = '';
    for (let i = 0; i < limit; i += 1) {
      const value = readU8(entry.valueOffset + i);
      if (value === 0) break;
      out += String.fromCharCode(value);
    }
    return out.trim();
  };
  const readPointer = (entry: IfdEntry | undefined): number | null => {
    if (!entry) return null;
    if (entry.type !== 4 && entry.type !== 3) return null;
    return entry.type === 4 ? readU32(entry.valueOffset) : readU16(entry.valueOffset);
  };
  const readRational = (entry: IfdEntry, index: number): number => {
    const offset = entry.valueOffset + index * 8;
    if (offset + 8 > tiffEnd) return Number.NaN;
    const numerator = readU32(offset);
    const denominator = readU32(offset + 4);
    return denominator === 0 ? Number.NaN : numerator / denominator;
  };
  const readGpsCoordinate = (entries: Map<number, IfdEntry>, valueTag: number, refTag: number): number | null => {
    const valueEntry = entries.get(valueTag);
    const refEntry = entries.get(refTag);
    if (!valueEntry || !refEntry) return null;
    const degrees = readRational(valueEntry, 0);
    const minutes = readRational(valueEntry, 1);
    const seconds = readRational(valueEntry, 2);
    if (![degrees, minutes, seconds].every(Number.isFinite)) return null;
    let coordinate = degrees + minutes / 60 + seconds / 3600;
    if (!Number.isFinite(coordinate)) return null;
    const ref = readString(refEntry).toUpperCase();
    if (ref.startsWith('S') || ref.startsWith('W')) coordinate = -coordinate;
    return coordinate;
  };

  const ifd0 = readIfd(ifd0Offset);
  let capturedAt: string | undefined;
  const exifPointer = readPointer(ifd0.get(0x8769));
  if (exifPointer !== null) {
    const exifIfd = readIfd(tiffStart + exifPointer);
    capturedAt = parseExifDate(readString(exifIfd.get(0x9003))) ?? parseExifDate(readString(exifIfd.get(0x9004)));
  }
  if (!capturedAt) capturedAt = parseExifDate(readString(ifd0.get(0x0132)));

  let geo: JpegExifInfo['geo'];
  const gpsPointer = readPointer(ifd0.get(0x8825));
  if (gpsPointer !== null) {
    const gpsIfd = readIfd(tiffStart + gpsPointer);
    const lat = readGpsCoordinate(gpsIfd, 0x0002, 0x0001);
    const lon = readGpsCoordinate(gpsIfd, 0x0004, 0x0003);
    if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) geo = { lat, lon };
  }

  const result: JpegExifInfo = {};
  if (capturedAt) result.capturedAt = capturedAt;
  if (geo) result.geo = geo;
  return result;
}

/** Читает дату съёмки и GPS-координаты из EXIF JPEG. При отсутствии EXIF или ошибке возвращает пустой объект. */
export function readJpegExif(bytes: Uint8Array): JpegExifInfo {
  try {
    return parseJpegExif(bytes);
  } catch {
    return {};
  }
}
