import { describe, expect, it } from 'vitest';
import type { FieldAttachment, PhotoCaptureMeta } from '../src/core/pto/model';
import {
  PHOTO_ALBUM_WITHOUT_ZONE,
  PHOTO_QR_PREFIX,
  PHOTO_STAGE_LABELS,
  buildPhotoAlbums,
  buildPhotoPairKey,
  buildPhotoPairs,
  buildPhotoQrPayload,
  buildPhotoStats,
  collectPhotoItems,
  describePhotoMeta,
  formatPhotoGeo,
  isPhotoAttachment,
  normalizePhotoMeta,
  parseGeoInput,
  parsePhotoQrPayload,
  photoAlbumName,
  resolvePhotoQrTarget,
} from '../src/core/pto/photoFixation';
import { readJpegExif } from '../src/infrastructure/media/exif';

const TS = '2026-03-10T10:00:00.000Z';

function photo(
  id: string,
  over: {
    createdAt?: string;
    ownerKind?: FieldAttachment['ownerKind'];
    mimeType?: string;
    fileName?: string;
    photo?: PhotoCaptureMeta;
  } = {},
): FieldAttachment {
  return {
    id,
    projectId: 'p1',
    ownerKind: over.ownerKind ?? 'photo',
    ownerId: 'album',
    fileName: over.fileName ?? `${id}.jpg`,
    mimeType: over.mimeType ?? 'image/jpeg',
    sizeBytes: 1024,
    sha256: 'abc',
    dataBase64: '',
    createdAt: over.createdAt ?? TS,
    ...(over.photo ? { photo: over.photo } : {}),
  };
}

describe('photo fixation meta and albums', () => {
  it('selects only site photo attachments and skips schemes, drawings and certificates', () => {
    expect(isPhotoAttachment(photo('p1'))).toBe(true);
    expect(isPhotoAttachment(photo('p2', { ownerKind: 'inspection', mimeType: 'image/png' }))).toBe(true);
    expect(isPhotoAttachment(photo('p3', { ownerKind: 'act' }))).toBe(true);
    expect(isPhotoAttachment(photo('p4', { ownerKind: 'element' }))).toBe(true);
    expect(isPhotoAttachment(photo('s1', { ownerKind: 'scheme' }))).toBe(false);
    expect(isPhotoAttachment(photo('d1', { ownerKind: 'drawing' }))).toBe(false);
    expect(isPhotoAttachment(photo('b1', { ownerKind: 'batch' }))).toBe(false);
    expect(isPhotoAttachment(photo('pdf1', { ownerKind: 'inspection', mimeType: 'application/pdf', fileName: 'act.pdf' }))).toBe(false);
    expect(isPhotoAttachment(photo('jpeg-by-name', { ownerKind: 'inspection', mimeType: 'application/octet-stream', fileName: 'site.JPG' }))).toBe(true);
    expect(isPhotoAttachment(null)).toBe(false);
  });

  it('normalizes photo metadata with date fallback and coordinate validation', () => {
    const empty = normalizePhotoMeta(undefined, { createdAt: TS });
    expect(empty.capturedAt).toBe(TS);
    expect(empty.geo).toBeNull();
    expect(empty.album).toBe('');
    expect(empty.stage).toBeNull();

    const normalized = normalizePhotoMeta({
      capturedAt: 'not-a-date',
      geo: { lat: 120, lon: 37 },
      axis: ' А–Б ',
      level: ' Этаж 2 ',
      elementId: ' el-1 ',
      album: ' Захватка 1 ',
      stage: 'before',
      comment: ' Узел ',
      author: ' Прораб ',
      exif: true,
    }, { createdAt: TS });
    expect(normalized.capturedAt).toBe(TS);
    expect(normalized.geo).toBeNull();
    expect(normalized.axis).toBe('А–Б');
    expect(normalized.level).toBe('Этаж 2');
    expect(normalized.elementId).toBe('el-1');
    expect(normalized.album).toBe('Захватка 1');
    expect(normalized.stage).toBe('before');
    expect(normalized.comment).toBe('Узел');
    expect(normalized.author).toBe('Прораб');
    expect(normalized.exif).toBe(true);

    const withGeo = normalizePhotoMeta({
      capturedAt: '2026-03-11T08:30:00.000Z',
      geo: { lat: 55.7558, lon: 37.6173, accuracyM: 12, source: 'gps' },
      stage: 'after',
    }, { createdAt: TS });
    expect(withGeo.capturedAt).toBe('2026-03-11T08:30:00.000Z');
    expect(withGeo.geo).toEqual({ lat: 55.7558, lon: 37.6173, accuracyM: 12, source: 'gps' });
    expect(normalizePhotoMeta({ geo: { lat: 55, lon: 200 } }, { createdAt: TS }).geo).toBeNull();
    expect(normalizePhotoMeta({ geo: { lat: 55.1, lon: -37.2, accuracyM: -5 } }, { createdAt: TS }).geo).toEqual({ lat: 55.1, lon: -37.2, accuracyM: null });
  });

  it('names albums by capture zone and builds photo albums sorted with default album last', () => {
    expect(photoAlbumName('')).toBe(PHOTO_ALBUM_WITHOUT_ZONE);
    expect(photoAlbumName('   ')).toBe(PHOTO_ALBUM_WITHOUT_ZONE);
    expect(photoAlbumName(' Захватка 1 ')).toBe('Захватка 1');

    const items = collectPhotoItems([
      photo('a1', { photo: { album: 'Захватка 1', capturedAt: '2026-03-10T09:00:00.000Z' } }),
      photo('a2', { photo: { album: 'Захватка 1', capturedAt: '2026-03-10T11:00:00.000Z' } }),
      photo('b1', { ownerKind: 'inspection', photo: { album: 'Захватка 2', capturedAt: '2026-03-10T12:00:00.000Z' } }),
      photo('c1', { photo: { capturedAt: '2026-03-10T08:00:00.000Z' } }),
      photo('s1', { ownerKind: 'scheme' }),
      photo('pdf1', { mimeType: 'application/pdf' }),
    ]);
    expect(items).toHaveLength(4);
    const albums = buildPhotoAlbums(items);
    expect(albums.map(album => album.name)).toEqual(['Захватка 1', 'Захватка 2', PHOTO_ALBUM_WITHOUT_ZONE]);
    expect(albums[0].count).toBe(2);
    expect(albums[0].photos.map(item => item.attachment.id)).toEqual(['a2', 'a1']);
    expect(albums[0].lastCapturedAt).toBe('2026-03-10T11:00:00.000Z');
    expect(albums[2].count).toBe(1);
  });

  it('builds before/after pairs by the same capture binding', () => {
    const baseMeta: PhotoCaptureMeta = { album: 'Захватка 1', axis: 'А–Б', level: 'Этаж 2', elementId: 'el-1' };
    expect(buildPhotoPairKey(baseMeta)).toBe('Захватка 1|А–Б|Этаж 2|el-1');
    expect(buildPhotoPairKey({})).toBe('');
    expect(buildPhotoPairKey({ axis: '1-2' })).not.toBe(buildPhotoPairKey({ axis: '2-3' }));

    const items = collectPhotoItems([
      photo('before-early', { photo: { ...baseMeta, stage: 'before', capturedAt: '2026-03-10T08:00:00.000Z' } }),
      photo('before-late', { photo: { ...baseMeta, stage: 'before', capturedAt: '2026-03-10T09:00:00.000Z' } }),
      photo('after-1', { photo: { ...baseMeta, stage: 'after', capturedAt: '2026-03-11T10:00:00.000Z' } }),
      photo('after-2', { photo: { ...baseMeta, stage: 'after', capturedAt: '2026-03-12T10:00:00.000Z' } }),
      photo('only-before', { photo: { album: 'Захватка 2', axis: 'В–Г', stage: 'before' } }),
      photo('no-stage', { photo: { ...baseMeta } }),
      photo('no-binding', { photo: { stage: 'before' } }),
    ]);
    const pairs = buildPhotoPairs(items);
    expect(pairs).toHaveLength(2);
    const complete = pairs.find(pair => pair.complete);
    expect(complete?.axis).toBe('А–Б');
    expect(complete?.level).toBe('Этаж 2');
    expect(complete?.elementId).toBe('el-1');
    expect(complete?.before?.attachment.id).toBe('before-early');
    expect(complete?.after?.attachment.id).toBe('after-2');
    const incomplete = pairs.find(pair => !pair.complete);
    expect(incomplete?.before?.attachment.id).toBe('only-before');
    expect(incomplete?.after).toBeNull();
    expect(pairs[0].complete).toBe(true);
    expect(pairs[1].complete).toBe(false);
  });

  it('counts photo fixation stats', () => {
    const items = collectPhotoItems([
      photo('p1', { photo: { album: 'Захватка 1', stage: 'before', geo: { lat: 55.75, lon: 37.61 } } }),
      photo('p2', { photo: { album: 'Захватка 1', stage: 'after' } }),
      photo('p3', { photo: { stage: 'after' } }),
    ]);
    const pairs = buildPhotoPairs(items);
    const stats = buildPhotoStats(items, pairs);
    expect(stats).toEqual({
      total: 3,
      withGeo: 1,
      albums: 2,
      pairs: 1,
      completePairs: 1,
      before: 1,
      after: 2,
    });
  });
});

describe('photo fixation geo and QR', () => {
  it('parses manual geo input and formats coordinates', () => {
    expect(parseGeoInput('', '')).toEqual({ geo: null, errors: [] });
    const parsed = parseGeoInput('55,7558', '37.6173');
    expect(parsed.errors).toEqual([]);
    expect(parsed.geo).toEqual({ lat: 55.7558, lon: 37.6173, accuracyM: null, source: 'manual' });
    expect(parseGeoInput('55.75', '').errors[0]).toMatch(/обе координаты/);
    expect(parseGeoInput('abc', '37').errors[0]).toMatch(/Широта/);
    expect(parseGeoInput('55', '181').errors[0]).toMatch(/Долгота/);
    expect(formatPhotoGeo({ lat: 55.7558, lon: 37.6173, accuracyM: 12 })).toBe('55.75580, 37.61730 (±12 м)');
    expect(formatPhotoGeo({ lat: 55.7558, lon: 37.6173 })).toBe('55.75580, 37.61730');
    expect(formatPhotoGeo(null)).toBe('');
  });

  it('round-trips QR payloads for album, photo and pair', () => {
    const albumPayload = buildPhotoQrPayload('album', 'Захватка 1');
    expect(albumPayload.startsWith(`${PHOTO_QR_PREFIX}|album|`)).toBe(true);
    expect(parsePhotoQrPayload(albumPayload)).toEqual({ kind: 'album', key: 'Захватка 1' });

    const photoPayload = buildPhotoQrPayload('photo', 'photo-id-42');
    expect(parsePhotoQrPayload(photoPayload)).toEqual({ kind: 'photo', key: 'photo-id-42' });

    const pairPayload = buildPhotoQrPayload('pair', 'Захватка 1|А–Б|Этаж 2|el-1');
    expect(parsePhotoQrPayload(pairPayload)).toEqual({ kind: 'pair', key: 'Захватка 1|А–Б|Этаж 2|el-1' });

    expect(parsePhotoQrPayload('EOP1:other')).toBeNull();
    expect(parsePhotoQrPayload(`${PHOTO_QR_PREFIX}|unknown|abc`)).toBeNull();
    expect(parsePhotoQrPayload(`${PHOTO_QR_PREFIX}|album|`)).toBeNull();
  });

  it('resolves QR targets against project photos and pairs', () => {
    const items = collectPhotoItems([
      photo('p1', { photo: { album: 'Захватка 1', axis: 'А–Б', stage: 'before' } }),
      photo('p2', { photo: { album: 'Захватка 1', axis: 'А–Б', stage: 'after' } }),
    ]);
    const pairs = buildPhotoPairs(items);
    expect(resolvePhotoQrTarget(buildPhotoQrPayload('album', 'Захватка 1'), items, pairs)).toEqual({ kind: 'album', album: 'Захватка 1' });
    const photoResolved = resolvePhotoQrTarget(buildPhotoQrPayload('photo', 'p2'), items, pairs);
    expect(photoResolved?.kind).toBe('photo');
    if (photoResolved?.kind === 'photo') expect(photoResolved.item.attachment.id).toBe('p2');
    const pairResolved = resolvePhotoQrTarget(buildPhotoQrPayload('pair', pairs[0].key), items, pairs);
    expect(pairResolved?.kind).toBe('pair');
    expect(resolvePhotoQrTarget(buildPhotoQrPayload('album', 'Захватка 9'), items, pairs)).toBeNull();
    expect(resolvePhotoQrTarget(buildPhotoQrPayload('photo', 'missing'), items, pairs)).toBeNull();
    expect(resolvePhotoQrTarget('bad payload', items, pairs)).toBeNull();
  });

  it('describes photo binding for cards and lists', () => {
    const [item] = collectPhotoItems([
      photo('p1', { photo: { axis: 'А–Б', level: 'Этаж 2', stage: 'before' } }),
    ]);
    expect(describePhotoMeta(item, 'К-1 · Колонна')).toBe('Ось: А–Б · Этаж 2 · Элемент: К-1 · Колонна · До работ');
    expect(PHOTO_STAGE_LABELS.after).toBe('После работ');
    const [plain] = collectPhotoItems([photo('p2')]);
    expect(describePhotoMeta(plain)).toBe('');
  });
});

function buildExifJpeg(): Uint8Array {
  const tiff: number[] = [];
  const u16 = (value: number) => { tiff.push(value & 0xff, (value >> 8) & 0xff); };
  const u32 = (value: number) => { tiff.push(value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >> 24) & 0xff); };
  // TIFF header: little-endian, magic 42, IFD0 offset 8.
  tiff.push(0x49, 0x49);
  u16(42);
  u32(8);
  // IFD0: ExifIFD pointer (38) and GPS IFD pointer (76).
  u16(2);
  u16(0x8769); u16(4); u32(1); u32(38);
  u16(0x8825); u16(4); u32(1); u32(76);
  u32(0);
  // Exif IFD at 38: DateTimeOriginal string at 56.
  u16(1);
  u16(0x9003); u16(2); u32(20); u32(56);
  u32(0);
  for (const ch of '2026:03:15 10:20:30') tiff.push(ch.charCodeAt(0));
  tiff.push(0);
  // GPS IFD at 76: latitude N 55°45'30", longitude E 37°37'15".
  u16(4);
  u16(0x0001); u16(2); u32(2); tiff.push(0x4e, 0, 0, 0); // 'N'
  u16(0x0002); u16(5); u32(3); u32(130);
  u16(0x0003); u16(2); u32(2); tiff.push(0x45, 0, 0, 0); // 'E'
  u16(0x0004); u16(5); u32(3); u32(154);
  u32(0);
  const rational = (value: number) => { u32(value); u32(1); };
  rational(55); rational(45); rational(30);
  rational(37); rational(37); rational(15);

  const app1Length = 2 + 6 + tiff.length;
  const jpeg: number[] = [0xff, 0xd8, 0xff, 0xe1, (app1Length >> 8) & 0xff, app1Length & 0xff];
  for (const ch of 'Exif') jpeg.push(ch.charCodeAt(0));
  jpeg.push(0, 0);
  jpeg.push(...tiff);
  jpeg.push(0xff, 0xd9);
  return new Uint8Array(jpeg);
}

describe('jpeg exif reader', () => {
  it('reads capture time and GPS coordinates from EXIF', () => {
    const info = readJpegExif(buildExifJpeg());
    expect(info.capturedAt).toBe(new Date(2026, 2, 15, 10, 20, 30).toISOString());
    expect(info.geo?.lat).toBeCloseTo(55 + 45 / 60 + 30 / 3600, 6);
    expect(info.geo?.lon).toBeCloseTo(37 + 37 / 60 + 15 / 3600, 6);
  });

  it('returns empty info for jpeg without EXIF and for malformed bytes', () => {
    expect(readJpegExif(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toEqual({});
    expect(readJpegExif(new Uint8Array([1, 2, 3, 4]))).toEqual({});
    expect(readJpegExif(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66]))).toEqual({});
  });
});
