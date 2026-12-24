import type { FieldAttachment, PhotoCaptureMeta, PhotoGeo, PhotoStage } from './model';

/** Префикс строки QR-кода быстрого просмотра фотофиксации. */
export const PHOTO_QR_PREFIX = 'EOP-PHOTO';
export const PHOTO_ALBUM_WITHOUT_ZONE = 'Без захватки';

export const PHOTO_STAGE_LABELS: Record<PhotoStage, string> = {
  before: 'До работ',
  after: 'После работ',
};

/** Типы вложений, которые считаются фотоматериалами площадки. */
export const PHOTO_OWNER_KINDS: readonly FieldAttachment['ownerKind'][] = ['photo', 'inspection', 'act', 'element'];

export interface PhotoFixationItem {
  attachment: FieldAttachment;
  meta: PhotoCaptureMeta & { capturedAt: string };
  album: string;
  stage: PhotoStage | null;
  pairKey: string;
  hasGeo: boolean;
  takenBy: string;
}

export interface PhotoAlbum {
  name: string;
  photos: PhotoFixationItem[];
  count: number;
  lastCapturedAt: string | null;
}

export interface PhotoPair {
  key: string;
  album: string;
  axis: string;
  level: string;
  elementId: string | null;
  before: PhotoFixationItem | null;
  after: PhotoFixationItem | null;
  complete: boolean;
}

export interface PhotoFixationStats {
  total: number;
  withGeo: number;
  albums: number;
  pairs: number;
  completePairs: number;
  before: number;
  after: number;
}

export type PhotoQrKind = 'album' | 'photo' | 'pair';

export interface PhotoQrTarget {
  kind: PhotoQrKind;
  key: string;
}

export type PhotoQrResolution =
  | { kind: 'album'; album: string }
  | { kind: 'photo'; item: PhotoFixationItem }
  | { kind: 'pair'; pair: PhotoPair };

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Является ли вложение фотографией площадки (а не схемой, чертежом или сканом паспорта). */
export function isPhotoAttachment(attachment: FieldAttachment | null | undefined): boolean {
  if (!attachment) return false;
  if (!PHOTO_OWNER_KINDS.includes(attachment.ownerKind)) return false;
  const mime = typeof attachment.mimeType === 'string' ? attachment.mimeType.trim().toLowerCase() : '';
  if (mime.startsWith('image/')) return true;
  if (mime && mime !== 'application/octet-stream' && mime !== 'binary/octet-stream') return false;
  return /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(attachment.fileName || '');
}

export function normalizePhotoGeo(raw: unknown): PhotoGeo | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const lat = typeof record.lat === 'number' ? record.lat : Number(record.lat);
  const lon = typeof record.lon === 'number' ? record.lon : Number(record.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const accuracy = typeof record.accuracyM === 'number' && Number.isFinite(record.accuracyM) && record.accuracyM >= 0
    ? record.accuracyM
    : null;
  const source = record.source === 'exif' || record.source === 'gps' || record.source === 'manual' ? record.source : undefined;
  return {
    lat,
    lon,
    accuracyM: accuracy,
    ...(source ? { source } : {}),
  };
}

export function normalizePhotoMeta(
  raw: unknown,
  fallback: { createdAt: string; author?: string } = { createdAt: new Date().toISOString() },
): PhotoCaptureMeta & { capturedAt: string } {
  const record = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const capturedAt = typeof record.capturedAt === 'string' && Number.isFinite(Date.parse(record.capturedAt))
    ? record.capturedAt
    : fallback.createdAt;
  const stage: PhotoStage | null = record.stage === 'before' || record.stage === 'after' ? record.stage : null;
  const source = record.source === 'camera' || record.source === 'file' ? record.source : undefined;
  const elementId = textOf(record.elementId);
  return {
    capturedAt,
    geo: normalizePhotoGeo(record.geo),
    axis: textOf(record.axis),
    level: textOf(record.level),
    elementId: elementId || null,
    album: textOf(record.album),
    stage,
    comment: textOf(record.comment),
    author: textOf(record.author) || (fallback.author ? fallback.author.trim() : ''),
    source,
    exif: record.exif === true,
  };
}

export function photoAlbumName(album?: string | null): string {
  const trimmed = textOf(album);
  return trimmed || PHOTO_ALBUM_WITHOUT_ZONE;
}

/** Ключ пары «до/после»: совпадение захватки, оси, этажа и конструктивного элемента. */
export function buildPhotoPairKey(meta: PhotoCaptureMeta): string {
  const parts = [
    textOf(meta.album),
    textOf(meta.axis),
    textOf(meta.level),
    textOf(meta.elementId),
  ].map(part => part.replace(/\|/g, '/'));
  if (parts.every(part => !part)) return '';
  return parts.join('|');
}

export function readPhotoItem(attachment: FieldAttachment): PhotoFixationItem {
  const meta = normalizePhotoMeta(attachment.photo, { createdAt: attachment.createdAt });
  return {
    attachment,
    meta,
    album: photoAlbumName(meta.album),
    stage: meta.stage ?? null,
    pairKey: buildPhotoPairKey(meta),
    hasGeo: Boolean(meta.geo),
    takenBy: textOf(meta.author),
  };
}

export function collectPhotoItems(attachments: readonly FieldAttachment[]): PhotoFixationItem[] {
  return attachments.filter(isPhotoAttachment).map(readPhotoItem);
}

function capturedTime(item: PhotoFixationItem): number {
  const value = Date.parse(item.meta.capturedAt);
  return Number.isFinite(value) ? value : 0;
}

/** Альбомы по захваткам: группировка фото по названию захватки. */
export function buildPhotoAlbums(items: readonly PhotoFixationItem[]): PhotoAlbum[] {
  const groups = new Map<string, PhotoFixationItem[]>();
  for (const item of items) {
    const list = groups.get(item.album) ?? [];
    list.push(item);
    groups.set(item.album, list);
  }
  return [...groups.entries()]
    .map(([name, photos]) => {
      const sorted = [...photos].sort((left, right) => capturedTime(right) - capturedTime(left));
      return {
        name,
        photos: sorted,
        count: sorted.length,
        lastCapturedAt: sorted[0]?.meta.capturedAt ?? null,
      };
    })
    .sort((left, right) => {
      if (left.name === PHOTO_ALBUM_WITHOUT_ZONE) return 1;
      if (right.name === PHOTO_ALBUM_WITHOUT_ZONE) return -1;
      return left.name.localeCompare(right.name, 'ru');
    });
}

/** Пары «до/после»: фото с одинаковой привязкой (захватка, ось, этаж, элемент) и разными стадиями. */
export function buildPhotoPairs(items: readonly PhotoFixationItem[]): PhotoPair[] {
  const pairs = new Map<string, PhotoPair>();
  for (const item of items) {
    if (!item.stage || !item.pairKey) continue;
    const existing = pairs.get(item.pairKey);
    const pair: PhotoPair = existing ?? {
      key: item.pairKey,
      album: item.album,
      axis: textOf(item.meta.axis),
      level: textOf(item.meta.level),
      elementId: item.meta.elementId ?? null,
      before: null,
      after: null,
      complete: false,
    };
    if (item.stage === 'before') {
      if (!pair.before || capturedTime(item) < capturedTime(pair.before)) pair.before = item;
    } else if (!pair.after || capturedTime(item) > capturedTime(pair.after)) {
      pair.after = item;
    }
    pairs.set(item.pairKey, pair);
  }
  return [...pairs.values()]
    .map(pair => ({ ...pair, complete: Boolean(pair.before && pair.after) }))
    .sort((left, right) => {
      if (left.complete !== right.complete) return left.complete ? -1 : 1;
      return left.key.localeCompare(right.key, 'ru');
    });
}

export function buildPhotoStats(items: readonly PhotoFixationItem[], pairs: readonly PhotoPair[]): PhotoFixationStats {
  return {
    total: items.length,
    withGeo: items.filter(item => item.hasGeo).length,
    albums: buildPhotoAlbums(items).length,
    pairs: pairs.length,
    completePairs: pairs.filter(pair => pair.complete).length,
    before: items.filter(item => item.stage === 'before').length,
    after: items.filter(item => item.stage === 'after').length,
  };
}

export function parseGeoInput(latText: string, lonText: string): { geo: PhotoGeo | null; errors: string[] } {
  const normalizedLat = latText.trim().replace(',', '.');
  const normalizedLon = lonText.trim().replace(',', '.');
  if (!normalizedLat && !normalizedLon) return { geo: null, errors: [] };
  const errors: string[] = [];
  if (!normalizedLat || !normalizedLon) {
    errors.push('Укажите обе координаты — широту и долготу.');
    return { geo: null, errors };
  }
  const lat = Number(normalizedLat);
  const lon = Number(normalizedLon);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90) errors.push('Широта должна быть числом от −90 до 90.');
  if (!Number.isFinite(lon) || Math.abs(lon) > 180) errors.push('Долгота должна быть числом от −180 до 180.');
  if (errors.length > 0) return { geo: null, errors };
  return { geo: { lat, lon, accuracyM: null, source: 'manual' }, errors: [] };
}

export function formatPhotoGeo(geo: PhotoGeo | null | undefined): string {
  if (!geo) return '';
  const base = `${geo.lat.toFixed(5)}, ${geo.lon.toFixed(5)}`;
  if (typeof geo.accuracyM === 'number' && geo.accuracyM > 0) return `${base} (±${Math.round(geo.accuracyM)} м)`;
  return base;
}

export function describePhotoMeta(item: PhotoFixationItem, elementLabel?: string): string {
  const parts: string[] = [];
  if (item.meta.axis) parts.push(`Ось: ${item.meta.axis}`);
  if (item.meta.level) parts.push(/^этаж/i.test(item.meta.level) ? item.meta.level : `Этаж: ${item.meta.level}`);
  if (elementLabel) parts.push(`Элемент: ${elementLabel}`);
  if (item.meta.stage) parts.push(PHOTO_STAGE_LABELS[item.meta.stage]);
  return parts.join(' · ');
}

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(value: string): string | null {
  try {
    const standard = value.replace(/-/g, '+').replace(/_/g, '/');
    const pad = standard.length % 4 === 0 ? '' : '='.repeat(4 - (standard.length % 4));
    const binary = atob(standard + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** Строка QR-кода быстрого просмотра: альбом, фото или пара «до/после». */
export function buildPhotoQrPayload(kind: PhotoQrKind, key: string): string {
  return `${PHOTO_QR_PREFIX}|${kind}|${encodeBase64Url(key)}`;
}

export function parsePhotoQrPayload(text: string): PhotoQrTarget | null {
  const parts = text.trim().split('|');
  if (parts.length !== 3 || parts[0] !== PHOTO_QR_PREFIX) return null;
  const kind = parts[1];
  if (kind !== 'album' && kind !== 'photo' && kind !== 'pair') return null;
  const key = decodeBase64Url(parts[2]);
  if (!key) return null;
  return { kind, key };
}

/** Находит объект фотофиксации по отсканированному QR-коду. */
export function resolvePhotoQrTarget(
  payloadText: string,
  items: readonly PhotoFixationItem[],
  pairs: readonly PhotoPair[],
): PhotoQrResolution | null {
  const target = parsePhotoQrPayload(payloadText);
  if (!target) return null;
  if (target.kind === 'photo') {
    const item = items.find(candidate => candidate.attachment.id === target.key);
    return item ? { kind: 'photo', item } : null;
  }
  if (target.kind === 'album') {
    const album = target.key.trim();
    if (!album) return null;
    return items.some(item => item.album === album) ? { kind: 'album', album } : null;
  }
  const pair = pairs.find(candidate => candidate.key === target.key);
  return pair ? { kind: 'pair', pair } : null;
}
