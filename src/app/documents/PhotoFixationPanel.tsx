import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Copy,
  Edit3,
  Images,
  Link2,
  MapPin,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { ConstructionElement, Level } from '../../core/projects/model';
import type { FieldAttachment, PhotoCaptureMeta, PhotoGeo, PhotoStage } from '../../core/pto/model';
import {
  PHOTO_ALBUM_WITHOUT_ZONE,
  PHOTO_STAGE_LABELS,
  buildPhotoAlbums,
  buildPhotoPairs,
  buildPhotoQrPayload,
  buildPhotoStats,
  collectPhotoItems,
  formatPhotoGeo,
  parseGeoInput,
  photoAlbumName,
  resolvePhotoQrTarget,
  type PhotoFixationItem,
  type PhotoPair,
  type PhotoQrKind,
} from '../../core/pto/photoFixation';
import { loadCurrentTeamMember } from '../../infrastructure/sync/teamStorage';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { bytesToBase64, compressSiteImage, sha256Hex } from '../../infrastructure/media/imageCompression';
import { readJpegExif } from '../../infrastructure/media/exif';
import { generateQrMatrix, qrMatrixToSvgDataUrl } from '../../infrastructure/p2p/qrCode';

interface BrowserBarcodeDetector {
  detect: (src: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

type StageFilter = 'all' | PhotoStage | 'none';
type ViewerTarget =
  | { kind: 'album'; album: string }
  | { kind: 'photo'; id: string }
  | { kind: 'pair'; key: string };

const pad2 = (value: number) => String(value).padStart(2, '0');

const toLocalDateTimeInput = (date: Date): string =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

const fromLocalDateTimeInput = (value: string): string | null => {
  if (!value.trim()) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
};

const fmtDateTime = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('ru-RU');
};

const levelText = (level: string): string => (/^этаж/i.test(level) ? level : `Этаж: ${level}`);

const pairLevelText = (level: string): string => (/^этаж/i.test(level) ? level : `этаж ${level}`);

function PhotoTile({
  item,
  elementLabel,
  onOpen,
  onQr,
  onEdit,
  onDelete,
  compact = false,
}: {
  item: PhotoFixationItem;
  elementLabel: (id: string | null | undefined) => string;
  onOpen?: (item: PhotoFixationItem) => void;
  onQr?: (item: PhotoFixationItem) => void;
  onEdit?: (item: PhotoFixationItem) => void;
  onDelete?: (item: PhotoFixationItem) => void;
  compact?: boolean;
}) {
  const element = item.meta.elementId ? elementLabel(item.meta.elementId) : '';
  return (
    <article className={`photo-card ${compact ? 'photo-card-compact' : ''}`} data-record-id={item.attachment.id}>
      <button
        type="button"
        className="photo-card-image"
        onClick={() => onOpen?.(item)}
        title="Открыть фото"
        aria-label={`Открыть фото ${item.attachment.fileName}`}
      >
        <img
          src={`data:${item.attachment.mimeType};base64,${item.attachment.dataBase64}`}
          alt={item.attachment.fileName}
          loading="lazy"
        />
      </button>
      <div className="photo-card-body">
        <b>{item.album}</b>
        <small>{fmtDateTime(item.meta.capturedAt)}</small>
        {item.meta.axis && <small>Ось: {item.meta.axis}</small>}
        {item.meta.level && <small>{levelText(item.meta.level)}</small>}
        {element && <small>Элемент: {element}</small>}
        {item.meta.stage && <span className={`photo-stage ${item.meta.stage}`}>{PHOTO_STAGE_LABELS[item.meta.stage]}</span>}
        {item.meta.geo
          ? <small className="photo-geo"><MapPin size={12} /> {formatPhotoGeo(item.meta.geo)}</small>
          : <small className="photo-no-geo">Без геометки</small>}
        {item.meta.comment && <p className="muted-copy">{item.meta.comment}</p>}
        {item.meta.author && <small>Автор: {item.meta.author}</small>}
        {(onOpen || onQr || onEdit || onDelete) && (
          <div className="section-actions">
            {onOpen && (
              <button type="button" className="secondary-button compact-button" onClick={() => onOpen(item)}>
                <Images size={14} /> Открыть
              </button>
            )}
            {onQr && (
              <button type="button" className="secondary-button compact-button" onClick={() => onQr(item)}>
                <QrCode size={14} /> QR
              </button>
            )}
            {onEdit && (
              <button type="button" className="secondary-button compact-button" onClick={() => onEdit(item)}>
                <Edit3 size={14} /> Привязка
              </button>
            )}
            {onDelete && item.attachment.ownerKind === 'photo' && (
              <button
                type="button"
                className="mini-icon-button danger"
                title="Удалить фото"
                aria-label={`Удалить фото ${item.attachment.fileName}`}
                onClick={() => onDelete(item)}
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

/** Экран «Фотофиксация»: геометка и время съёмки, привязка, альбомы по захваткам, пары «до/после» и QR-просмотр. */
export function PhotoFixationPanel({
  projectId,
  projectName,
  elements,
  levels,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  elements: ConstructionElement[];
  levels: Level[];
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [attachments, setAttachments] = useState<FieldAttachment[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [albumFilter, setAlbumFilter] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');

  // Форма съёмки и привязки (она же редактирование привязки существующего фото).
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [album, setAlbum] = useState('');
  const [axis, setAxis] = useState('');
  const [level, setLevel] = useState('');
  const [elementId, setElementId] = useState('');
  const [stage, setStage] = useState<'' | PhotoStage>('');
  const [comment, setComment] = useState('');
  const [capturedAt, setCapturedAt] = useState(() => toLocalDateTimeInput(new Date()));
  const [latText, setLatText] = useState('');
  const [lonText, setLonText] = useState('');
  const [geoAccuracy, setGeoAccuracy] = useState<number | null>(null);
  const [geoSource, setGeoSource] = useState<PhotoGeo['source'] | undefined>();
  const [exifApplied, setExifApplied] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);
  const [author, setAuthor] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formSectionRef = useRef<HTMLElement>(null);

  // QR и быстрый просмотр.
  const [qrView, setQrView] = useState<{ kind: PhotoQrKind; key: string; title: string } | null>(null);
  const [qrInput, setQrInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [viewer, setViewer] = useState<ViewerTarget | null>(null);

  const load = async (targetProjectId: string) => {
    if (!targetProjectId) {
      setAttachments([]);
      setLoadError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const list = await ptoRepository.listAttachments(targetProjectId);
        setAttachments(list);
        setLoadError('');
        setLoading(false);
        return;
      } catch (error) {
        if (attempt === 0) {
          await new Promise(resolve => window.setTimeout(resolve, 250));
          continue;
        }
        setLoadError(error instanceof Error ? error.message : 'Не удалось загрузить фотофиксацию.');
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setAlbumFilter(null);
    setStageFilter('all');
    setEditingId(null);
    setPendingFiles([]);
    setQrView(null);
    setQrInput('');
    setViewer(null);
    setAlbum('');
    setAxis('');
    setLevel('');
    setElementId('');
    setStage('');
    setComment('');
    setCapturedAt(toLocalDateTimeInput(new Date()));
    setLatText('');
    setLonText('');
    setGeoAccuracy(null);
    setGeoSource(undefined);
    setExifApplied(false);
    setAuthor(projectId ? loadCurrentTeamMember(projectId)?.name ?? '' : '');
    void load(projectId);
  }, [projectId]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach(track => track.stop());
  }, []);

  const items = useMemo(() => collectPhotoItems(attachments), [attachments]);
  const albums = useMemo(() => buildPhotoAlbums(items), [items]);
  const pairs = useMemo(() => buildPhotoPairs(items), [items]);
  const stats = useMemo(() => buildPhotoStats(items, pairs), [items, pairs]);

  const elementLabel = (id: string | null | undefined): string => {
    if (!id) return '';
    const element = elements.find(candidate => candidate.id === id);
    return element ? `${element.code} · ${element.name}` : '';
  };

  const pairTitle = (pair: PhotoPair): string => {
    const parts = [
      pair.album,
      pair.axis ? `ось ${pair.axis}` : '',
      pair.level ? pairLevelText(pair.level) : '',
      pair.elementId ? elementLabel(pair.elementId) : '',
    ].filter(Boolean);
    return parts.join(' · ') || 'Пара до/после';
  };

  const axisOptions = useMemo(
    () => [...new Set(items.map(item => item.meta.axis).filter((value): value is string => Boolean(value)))],
    [items],
  );
  const levelOptions = useMemo(
    () => [...new Set([...levels.map(item => item.name), ...items.map(item => item.meta.level).filter((value): value is string => Boolean(value))])],
    [levels, items],
  );

  const visibleItems = useMemo(() => {
    let list = items;
    if (albumFilter) list = list.filter(item => item.album === albumFilter);
    if (stageFilter === 'before' || stageFilter === 'after') list = list.filter(item => item.stage === stageFilter);
    else if (stageFilter === 'none') list = list.filter(item => !item.stage);
    return [...list].sort((left, right) => Date.parse(right.meta.capturedAt) - Date.parse(left.meta.capturedAt));
  }, [items, albumFilter, stageFilter]);

  const resetForm = () => {
    setEditingId(null);
    setPendingFiles([]);
    setAlbum('');
    setAxis('');
    setLevel('');
    setElementId('');
    setStage('');
    setComment('');
    setCapturedAt(toLocalDateTimeInput(new Date()));
    setLatText('');
    setLonText('');
    setGeoAccuracy(null);
    setGeoSource(undefined);
    setExifApplied(false);
    setAuthor(projectId ? loadCurrentTeamMember(projectId)?.name ?? '' : '');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const applyExifFromBytes = (bytes: Uint8Array) => {
    const exif = readJpegExif(bytes);
    if (exif.capturedAt) {
      setCapturedAt(toLocalDateTimeInput(new Date(exif.capturedAt)));
      setExifApplied(true);
    }
    if (exif.geo) {
      setLatText(exif.geo.lat.toFixed(6));
      setLonText(exif.geo.lon.toFixed(6));
      setGeoAccuracy(null);
      setGeoSource('exif');
      setExifApplied(true);
    }
    return exif;
  };

  const onPickFiles = (files: FileList | null) => {
    const picked = Array.from(files ?? []).filter(file =>
      file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name));
    if (picked.length === 0) {
      onNotify('Выберите фото (JPEG, PNG, WebP или HEIC).');
      return;
    }
    setPendingFiles(picked);
    setEditingId(null);
    void picked[0].arrayBuffer()
      .then(buffer => {
        const exif = applyExifFromBytes(new Uint8Array(buffer));
        if (exif.capturedAt || exif.geo) onNotify('Время и геометка подставлены из EXIF снимка — проверьте перед сохранением.');
      })
      .catch(() => undefined);
  };

  const detectGeo = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onNotify('Браузер не поддерживает геолокацию — введите координаты вручную.');
      return;
    }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      position => {
        setLatText(position.coords.latitude.toFixed(6));
        setLonText(position.coords.longitude.toFixed(6));
        setGeoAccuracy(typeof position.coords.accuracy === 'number' ? position.coords.accuracy : null);
        setGeoSource('gps');
        setGeoBusy(false);
        onNotify(`Геометка определена (точность ±${Math.round(position.coords.accuracy)} м).`);
      },
      error => {
        setGeoBusy(false);
        onNotify(error.code === 1
          ? 'Доступ к геолокации не разрешён — разрешите его в браузере или введите координаты вручную.'
          : 'Не удалось определить геометку — введите координаты вручную.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };

  const savePhoto = async () => {
    if (!projectId) return;
    const parsedGeo = parseGeoInput(latText, lonText);
    if (parsedGeo.errors.length > 0) {
      onNotify(parsedGeo.errors[0]);
      return;
    }
    if (!editingId && pendingFiles.length === 0) {
      onNotify('Выберите фото для сохранения (камера или файл).');
      return;
    }
    const meta: PhotoCaptureMeta = {
      capturedAt: fromLocalDateTimeInput(capturedAt) ?? new Date().toISOString(),
      geo: parsedGeo.geo
        ? { ...parsedGeo.geo, accuracyM: geoAccuracy, source: geoSource ?? parsedGeo.geo.source }
        : null,
      axis: axis.trim(),
      level: level.trim(),
      elementId: elementId || null,
      album: album.trim(),
      stage: stage || null,
      comment: comment.trim(),
      author: author.trim(),
      exif: exifApplied || undefined,
    };
    setBusy(true);
    try {
      if (editingId) {
        const existing = attachments.find(att => att.id === editingId);
        if (!existing) throw new Error('Фото не найдено — обновите список.');
        await ptoRepository.saveAttachment({ ...existing, photo: meta });
        onNotify('Привязка и метаданные фото обновлены.');
      } else {
        const albumName = photoAlbumName(meta.album);
        const now = new Date().toISOString();
        let saved = 0;
        for (const file of pendingFiles) {
          const packed = await compressSiteImage(file);
          const hash = await sha256Hex(packed.bytes);
          const attachment: FieldAttachment = {
            id: crypto.randomUUID(),
            projectId,
            ownerKind: 'photo',
            ownerId: albumName,
            fileName: packed.fileName,
            mimeType: packed.mimeType,
            sizeBytes: packed.bytes.length,
            sha256: hash,
            dataBase64: bytesToBase64(packed.bytes),
            createdAt: now,
            photo: { ...meta, album: meta.album?.trim() || '' },
          };
          await ptoRepository.saveAttachment(attachment);
          saved += 1;
        }
        onNotify(`Сохранено фото: ${saved} · альбом «${albumName}»${meta.stage ? ` · ${PHOTO_STAGE_LABELS[meta.stage]}` : ''}.`);
      }
      setPendingFiles([]);
      setEditingId(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setComment('');
      await load(projectId);
      await onChanged?.();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить фото — проверьте свободное место на устройстве.');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (item: PhotoFixationItem) => {
    setEditingId(item.attachment.id);
    setPendingFiles([]);
    setAlbum(item.meta.album?.trim() ?? '');
    setAxis(item.meta.axis?.trim() ?? '');
    setLevel(item.meta.level?.trim() ?? '');
    setElementId(item.meta.elementId ?? '');
    setStage(item.meta.stage ?? '');
    setComment(item.meta.comment?.trim() ?? '');
    setCapturedAt(toLocalDateTimeInput(new Date(item.meta.capturedAt)));
    setLatText(item.meta.geo ? item.meta.geo.lat.toFixed(6) : '');
    setLonText(item.meta.geo ? item.meta.geo.lon.toFixed(6) : '');
    setGeoAccuracy(item.meta.geo?.accuracyM ?? null);
    setGeoSource(item.meta.geo?.source);
    setExifApplied(Boolean(item.meta.exif));
    setAuthor(item.meta.author?.trim() ?? '');
    formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const deletePhoto = async (item: PhotoFixationItem) => {
    if (!projectId) return;
    if (!window.confirm(`Удалить фото «${item.attachment.fileName}»?`)) return;
    setBusy(true);
    try {
      await ptoRepository.deleteAttachment(item.attachment.id);
      if (editingId === item.attachment.id) resetForm();
      await load(projectId);
      await onChanged?.();
      onNotify('Фото удалено.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось удалить фото.');
    } finally {
      setBusy(false);
    }
  };

  const showQr = (kind: PhotoQrKind, key: string, title: string) => {
    setQrView({ kind, key, title });
  };

  const qrDataUrl = useMemo(() => {
    if (!qrView) return '';
    try {
      return qrMatrixToSvgDataUrl(generateQrMatrix(buildPhotoQrPayload(qrView.kind, qrView.key)));
    } catch {
      return '';
    }
  }, [qrView]);

  const qrPayload = qrView ? buildPhotoQrPayload(qrView.kind, qrView.key) : '';

  const copyQrPayload = async () => {
    if (!qrPayload) return;
    try {
      await navigator.clipboard.writeText(qrPayload);
      onNotify('Строка QR-кода скопирована.');
    } catch {
      onNotify(qrPayload);
    }
  };

  const openQrTarget = (kind: PhotoQrKind, key: string) => {
    if (kind === 'album') setViewer({ kind: 'album', album: key });
    else if (kind === 'photo') setViewer({ kind: 'photo', id: key });
    else setViewer({ kind: 'pair', key });
  };

  const openFromQr = (raw: string): boolean => {
    const resolution = resolvePhotoQrTarget(raw, items, pairs);
    if (!resolution) {
      onNotify('По QR-коду объект фотофиксации не найден в этом проекте.');
      return false;
    }
    if (resolution.kind === 'album') {
      setAlbumFilter(resolution.album);
      setViewer({ kind: 'album', album: resolution.album });
      onNotify(`Открыт альбом «${resolution.album}».`);
      return true;
    }
    if (resolution.kind === 'photo') {
      setViewer({ kind: 'photo', id: resolution.item.attachment.id });
      onNotify('Открыт просмотр фото по QR-коду.');
      return true;
    }
    setViewer({ kind: 'pair', key: resolution.pair.key });
    onNotify('Открыт просмотр пары «до/после» по QR-коду.');
    return true;
  };

  const openQrInput = () => {
    const value = qrInput.trim();
    if (!value) {
      onNotify('Вставьте строку QR-кода вида EOP-PHOTO|…');
      return;
    }
    openFromQr(value);
  };

  const stopScan = () => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    setScanning(false);
  };

  const startScan = async () => {
    const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BrowserBarcodeDetector }).BarcodeDetector;
    if (!DetectorCtor) {
      onNotify('В этом браузере нет BarcodeDetector. Наведите камеру телефона на QR-код, скопируйте строку EOP-PHOTO и вставьте её в поле ниже.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify('Нет доступа к камере браузера — вставьте строку EOP-PHOTO вручную.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setScanning(true);
      const detector = new DetectorCtor({ formats: ['qr_code'] });
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      }, 60);
      const poll = async () => {
        if (!streamRef.current) return;
        const video = videoRef.current;
        if (video && video.readyState >= 2) {
          try {
            const codes = await detector.detect(video);
            const hit = codes.find(code => code.rawValue && code.rawValue.startsWith('EOP-PHOTO|'));
            if (hit?.rawValue) {
              stopScan();
              openFromQr(hit.rawValue);
              return;
            }
          } catch {
            /* пропускаем кадр */
          }
        }
        if (streamRef.current) window.setTimeout(() => void poll(), 350);
      };
      window.setTimeout(() => void poll(), 400);
    } catch {
      stopScan();
      onNotify('Камера недоступна или доступ отклонён — вставьте строку EOP-PHOTO текстом.');
    }
  };

  const viewerData = (() => {
    if (!viewer) return null;
    if (viewer.kind === 'album') {
      const found = albums.find(entry => entry.name === viewer.album);
      return found ? { kind: 'album' as const, title: `Альбом «${found.name}»`, photos: found.photos } : null;
    }
    if (viewer.kind === 'pair') {
      const found = pairs.find(entry => entry.key === viewer.key);
      return found ? { kind: 'pair' as const, title: pairTitle(found), pair: found } : null;
    }
    const found = items.find(entry => entry.attachment.id === viewer.id);
    return found ? { kind: 'photo' as const, title: found.attachment.fileName, item: found } : null;
  })();

  if (!projectId) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ФОТОФИКСАЦИЯ 2.0</span>
            <h3>Фотофиксация с привязкой и альбомами</h3>
          </div>
          <Camera size={18} />
        </div>
        <p className="muted-copy">
          Создайте проект — здесь можно снимать и загружать фото с геометкой и временем съёмки, привязывать их к оси,
          этажу и конструктивному элементу, собирать альбомы по захваткам, пары «до/после» и открывать материалы
          по QR-коду с площадки.
        </p>
      </section>
    );
  }

  if (loadError && attachments.length === 0) {
    return (
      <div className="info-banner">
        <b>Не удалось загрузить фотофиксацию.</b> {loadError}
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="secondary-button" onClick={() => void load(projectId)}>
            <RefreshCw size={15} /> Повторить
          </button>
        </div>
      </div>
    );
  }

  if (loading && attachments.length === 0) {
    return <p className="muted-copy">Загрузка фотофиксации…</p>;
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 1. СВОДКА */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ФОТОФИКСАЦИЯ 2.0 · ПЛОЩАДКА</span>
            <h3>Фотофиксация — {projectName}</h3>
            <p className="muted-copy">
              Геометка и время съёмки, привязка к оси, этажу и конструктивному элементу, альбомы по захваткам,
              пары «до/после» и быстрый просмотр по QR-коду с площадки. Фото из журнала замечаний и актов тоже
              попадают в общую ленту.
            </p>
          </div>
          <Camera size={19} />
        </div>
        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card">
            <span>Фотоматериалов</span>
            <b>{stats.total}</b>
            <small>До работ: {stats.before} · после: {stats.after}</small>
          </div>
          <div className="metric-card">
            <span>Альбомов по захваткам</span>
            <b>{stats.albums}</b>
            <small>Группировка по захватке</small>
          </div>
          <div className="metric-card">
            <span>С геометкой</span>
            <b>{stats.withGeo} из {stats.total}</b>
            <small>Координаты точки съёмки</small>
          </div>
          <div className="metric-card">
            <span>Пар «до/после»</span>
            <b>{stats.completePairs} из {stats.pairs}</b>
            <small>Собрано полностью</small>
          </div>
        </div>
      </section>

      {/* 2. ФОРМА СЪЁМКИ И ПРИВЯЗКИ */}
      <section className="surface-card settings-section" ref={formSectionRef}>
        <div className="card-title">
          <div>
            <span className="kicker">ФОТОСЪЁМКА С ПРИВЯЗКОЙ</span>
            <h3>{editingId ? 'Изменить привязку фото' : 'Добавить фото с площадки'}</h3>
          </div>
          <Camera size={18} />
        </div>
        {!editingId && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              hidden
              onChange={event => onPickFiles(event.target.files)}
            />
            <div className="section-actions" style={{ marginTop: 8 }}>
              <button type="button" className="primary-button" disabled={busy} onClick={() => fileInputRef.current?.click()}>
                <Camera size={15} /> Выбрать фото / снять камерой
              </button>
              {pendingFiles.length > 0 && <span className="muted-copy">Выбрано файлов: {pendingFiles.length}</span>}
            </div>
            {pendingFiles.length > 0 && (
              <div className="photo-pending-list">
                {pendingFiles.map((file, index) => (
                  <div className="photo-pending-row" key={`${file.name}-${index}`}>
                    <span>{file.name}</span>
                    <small>{Math.max(1, Math.round(file.size / 1024))} КБ</small>
                    <button
                      type="button"
                      className="mini-icon-button danger"
                      title="Убрать из списка"
                      aria-label={`Убрать ${file.name}`}
                      onClick={() => setPendingFiles(old => old.filter((_, i) => i !== index))}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        <div className="form-grid" style={{ marginTop: 10 }}>
          <label>Захватка / альбом
            <input
              list="photo-album-options"
              value={album}
              disabled={busy}
              onChange={event => setAlbum(event.target.value)}
              placeholder="Например, Захватка 1"
            />
            <datalist id="photo-album-options">
              {albums.filter(entry => entry.name !== PHOTO_ALBUM_WITHOUT_ZONE).map(entry => <option key={entry.name} value={entry.name} />)}
            </datalist>
          </label>
          <label>Ось / участок
            <input
              list="photo-axis-options"
              value={axis}
              disabled={busy}
              onChange={event => setAxis(event.target.value)}
              placeholder="Например, А–Б / 1–4"
            />
            <datalist id="photo-axis-options">
              {axisOptions.map(value => <option key={value} value={value} />)}
            </datalist>
          </label>
          <label>Этаж / отметка
            <input
              list="photo-level-options"
              value={level}
              disabled={busy}
              onChange={event => setLevel(event.target.value)}
              placeholder="Например, Этаж 2 / +3.300"
            />
            <datalist id="photo-level-options">
              {levelOptions.map(value => <option key={value} value={value} />)}
            </datalist>
          </label>
          <label>Конструктивный элемент
            <select value={elementId} disabled={busy} onChange={event => setElementId(event.target.value)}>
              <option value="">Без привязки</option>
              {elements.map(element => <option key={element.id} value={element.id}>{element.code} · {element.name}</option>)}
            </select>
          </label>
          <label>Стадия пары «до/после»
            <select value={stage} disabled={busy} onChange={event => setStage(event.target.value as '' | PhotoStage)}>
              <option value="">Не входит в пару</option>
              <option value="before">{PHOTO_STAGE_LABELS.before}</option>
              <option value="after">{PHOTO_STAGE_LABELS.after}</option>
            </select>
          </label>
          <label>Время съёмки
            <input
              type="datetime-local"
              value={capturedAt}
              disabled={busy}
              onChange={event => setCapturedAt(event.target.value)}
            />
          </label>
          <label>Широта, °
            <input
              inputMode="decimal"
              value={latText}
              disabled={busy}
              onChange={event => { setLatText(event.target.value); setGeoSource('manual'); }}
              placeholder="55.7558"
            />
          </label>
          <label>Долгота, °
            <input
              inputMode="decimal"
              value={lonText}
              disabled={busy}
              onChange={event => { setLonText(event.target.value); setGeoSource('manual'); }}
              placeholder="37.6173"
            />
          </label>
          <label>Автор съёмки
            <input
              value={author}
              disabled={busy}
              onChange={event => setAuthor(event.target.value)}
              placeholder="Ф.И.О. / роль"
            />
          </label>
          <label className="form-wide">Комментарий к фото
            <input
              value={comment}
              disabled={busy}
              onChange={event => setComment(event.target.value)}
              placeholder="Что снято: узел, дефект, этап работ…"
            />
          </label>
          <div className="section-actions form-wide">
            <button type="button" className="secondary-button" disabled={busy || geoBusy} onClick={detectGeo}>
              <MapPin size={15} /> {geoBusy ? 'Определение…' : 'Определить геометку'}
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={busy || (!editingId && pendingFiles.length === 0)}
              onClick={() => void savePhoto()}
            >
              <Plus size={15} /> {editingId ? 'Сохранить привязку' : `Сохранить фото${pendingFiles.length > 1 ? ` (${pendingFiles.length})` : ''}`}
            </button>
            {(editingId || pendingFiles.length > 0 || album || axis || level || elementId || stage || comment || latText || lonText) && (
              <button type="button" className="secondary-button" disabled={busy} onClick={resetForm}>Сбросить</button>
            )}
          </div>
        </div>
        {exifApplied && (
          <p className="muted-copy" style={{ marginTop: 6 }}>
            Время и (или) координаты подставлены из EXIF снимка — проверьте значения перед сохранением.
          </p>
        )}
        {!editingId && pendingFiles.length > 0 && (
          <p className="muted-copy" style={{ marginTop: 6 }}>
            Общие привязка и метаданные будут применены ко всем выбранным фото ({pendingFiles.length}).
          </p>
        )}
      </section>

      {/* 3. QR И БЫСТРЫЙ ПРОСМОТР */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">БЫСТРЫЙ ПРОСМОТР ПО QR-КОДУ С ПЛОЩАДКИ</span>
            <h3>Показать QR или открыть по коду</h3>
          </div>
          <QrCode size={18} />
        </div>
        <p className="muted-copy" style={{ marginTop: 6 }}>
          Покажите QR-код альбома, пары или фото на площадке — второй телефон откроет этот же материал. Сканируйте
          камерой или вставьте строку EOP-PHOTO.
        </p>
        {qrView && (
          <div className="photo-qr-box">
            <div className="photo-qr-head">
              <b>{qrView.title}</b>
              <button type="button" className="mini-icon-button" onClick={() => setQrView(null)} aria-label="Скрыть QR-код">
                <X size={15} />
              </button>
            </div>
            <div className="photo-qr-body">
              {qrDataUrl
                ? <img src={qrDataUrl} alt={`QR-код: ${qrView.title}`} width={170} height={170} />
                : <small>Строка слишком длинная для QR — скопируйте её текстом.</small>}
              <div className="photo-qr-meta">
                <code>{qrPayload}</code>
                <div className="section-actions">
                  <button type="button" className="secondary-button compact-button" onClick={() => void copyQrPayload()}>
                    <Copy size={14} /> Скопировать строку
                  </button>
                  <button type="button" className="primary-button compact-button" onClick={() => openQrTarget(qrView.kind, qrView.key)}>
                    <Images size={14} /> Открыть просмотр
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        {scanning && (
          <div className="info-banner photo-scan-box">
            <div className="photo-scan-head">
              <b>Наведите камеру на QR-код с площадки</b>
              <button type="button" className="mini-icon-button" onClick={stopScan} aria-label="Остановить сканирование">
                <X size={15} />
              </button>
            </div>
            <video ref={videoRef} playsInline muted className="photo-scan-video" />
          </div>
        )}
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="secondary-button" onClick={() => void startScan()}>
            <QrCode size={15} /> Сканировать QR камерой
          </button>
        </div>
        <div className="form-grid" style={{ marginTop: 10 }}>
          <label className="form-wide">Строка QR-кода EOP-PHOTO|…
            <div className="inline-fact-edit" style={{ width: '100%' }}>
              <input
                value={qrInput}
                onChange={event => setQrInput(event.target.value)}
                placeholder="EOP-PHOTO|album|…"
                style={{ flex: 1 }}
              />
              <button type="button" className="primary-button compact-button" onClick={openQrInput}>
                <QrCode size={14} /> Открыть
              </button>
            </div>
          </label>
        </div>
      </section>

      {/* 4. АЛЬБОМЫ ПО ЗАХВАТКАМ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">АЛЬБОМЫ ПО ЗАХВАТКАМ</span>
            <h3>Альбомы фотофиксации — {albums.length}</h3>
          </div>
          <Images size={18} />
        </div>
        {albums.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Фото ещё не добавлены. Снимите или загрузите фото выше и укажите захватку — она станет альбомом.
          </p>
        ) : (
          <div className="photo-album-grid">
            {albums.map(entry => (
              <article className="photo-album-card" key={entry.name}>
                <div className="photo-album-cover">
                  {entry.photos[0] && (
                    <img
                      src={`data:${entry.photos[0].attachment.mimeType};base64,${entry.photos[0].attachment.dataBase64}`}
                      alt={`Альбом ${entry.name}`}
                      loading="lazy"
                    />
                  )}
                </div>
                <b>{entry.name}</b>
                <small>
                  Фото: {entry.count}
                  {entry.lastCapturedAt ? ` · последнее ${fmtDateTime(entry.lastCapturedAt)}` : ''}
                </small>
                <div className="section-actions">
                  <button
                    type="button"
                    className="primary-button compact-button"
                    onClick={() => { setAlbumFilter(entry.name); setViewer({ kind: 'album', album: entry.name }); }}
                  >
                    <Images size={14} /> Открыть
                  </button>
                  <button
                    type="button"
                    className="secondary-button compact-button"
                    onClick={() => showQr('album', entry.name, `QR альбома «${entry.name}»`)}
                  >
                    <QrCode size={14} /> QR альбома
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* 5. ПАРЫ ДО/ПОСЛЕ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ПАРЫ «ДО / ПОСЛЕ»</span>
            <h3>Сопоставление по привязке — {pairs.length}</h3>
          </div>
          <Link2 size={18} />
        </div>
        <p className="muted-copy" style={{ marginTop: 6 }}>
          Пары собираются автоматически: фото «до» и «после» с одинаковой захваткой, осью, этажом и конструктивным
          элементом.
        </p>
        {pairs.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Пар пока нет. Отметьте стадию «До работ» или «После работ» у фото с одинаковой привязкой.
          </p>
        ) : (
          <div className="photo-pair-grid">
            {pairs.map(pair => (
              <article className={`photo-pair ${pair.complete ? 'photo-pair-complete' : ''}`} key={pair.key}>
                <div className="photo-pair-head">
                  <b>{pairTitle(pair)}</b>
                  <span className={`status-pill ${pair.complete ? 'verified' : 'warning'}`}>
                    {pair.complete ? 'Пара собрана' : 'Ожидает второе фото'}
                  </span>
                </div>
                <div className="photo-pair-slots">
                  {(['before', 'after'] as const).map(stageKey => {
                    const photo = stageKey === 'before' ? pair.before : pair.after;
                    return (
                      <div className="photo-pair-slot" key={stageKey}>
                        <span className={`photo-stage ${stageKey}`}>{PHOTO_STAGE_LABELS[stageKey]}</span>
                        {photo ? (
                          <>
                            <img
                              src={`data:${photo.attachment.mimeType};base64,${photo.attachment.dataBase64}`}
                              alt={`${PHOTO_STAGE_LABELS[stageKey]}: ${pairTitle(pair)}`}
                              loading="lazy"
                            />
                            <small>{fmtDateTime(photo.meta.capturedAt)}</small>
                          </>
                        ) : (
                          <div className="photo-pair-empty">Нет фото</div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="section-actions">
                  <button
                    type="button"
                    className="secondary-button compact-button"
                    onClick={() => setViewer({ kind: 'pair', key: pair.key })}
                  >
                    <Images size={14} /> Открыть пару
                  </button>
                  <button
                    type="button"
                    className="secondary-button compact-button"
                    onClick={() => showQr('pair', pair.key, `QR пары: ${pairTitle(pair)}`)}
                  >
                    <QrCode size={14} /> QR пары
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* 6. ФОТОМАТЕРИАЛЫ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ФОТОМАТЕРИАЛЫ ПЛОЩАДКИ</span>
            <h3>Фото — {visibleItems.length} из {items.length}</h3>
          </div>
          <Camera size={18} />
        </div>
        <div className="form-grid" style={{ marginTop: 8 }}>
          <label>Альбом
            <select value={albumFilter ?? ''} onChange={event => setAlbumFilter(event.target.value || null)}>
              <option value="">Все альбомы ({items.length})</option>
              {albums.map(entry => <option key={entry.name} value={entry.name}>{entry.name} ({entry.count})</option>)}
            </select>
          </label>
          <label>Стадия
            <select value={stageFilter} onChange={event => setStageFilter(event.target.value as StageFilter)}>
              <option value="all">Все фото</option>
              <option value="before">{PHOTO_STAGE_LABELS.before}</option>
              <option value="after">{PHOTO_STAGE_LABELS.after}</option>
              <option value="none">Без стадии</option>
            </select>
          </label>
        </div>
        <div className="section-actions" style={{ marginTop: 8 }}>
          <button type="button" className="secondary-button compact-button" onClick={() => void load(projectId)}>
            <RefreshCw size={14} /> Обновить
          </button>
        </div>
        {visibleItems.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            {items.length === 0
              ? 'Фотоматериалов пока нет — добавьте первое фото с площадки.'
              : 'Фото с выбранным фильтром не найдены.'}
          </p>
        ) : (
          <div className="photo-gallery">
            {visibleItems.map(item => (
              <PhotoTile
                key={item.attachment.id}
                item={item}
                elementLabel={elementLabel}
                onOpen={photo => setViewer({ kind: 'photo', id: photo.attachment.id })}
                onQr={photo => showQr('photo', photo.attachment.id, `QR фото: ${photo.attachment.fileName}`)}
                onEdit={startEdit}
                onDelete={photo => void deletePhoto(photo)}
              />
            ))}
          </div>
        )}
      </section>

      {/* 7. БЫСТРЫЙ ПРОСМОТР */}
      {viewerData && (
        <div className="photo-viewer" role="dialog" aria-modal="true" aria-label="Быстрый просмотр фотофиксации">
          <div className="photo-viewer-panel">
            <div className="photo-viewer-head">
              <b>{viewerData.title}</b>
              <button type="button" className="mini-icon-button" onClick={() => setViewer(null)} aria-label="Закрыть просмотр">
                <X size={16} />
              </button>
            </div>
            <div className="photo-viewer-body">
              {viewerData.kind === 'album' && (
                <div className="photo-viewer-list">
                  {viewerData.photos.map(photo => (
                    <PhotoTile key={photo.attachment.id} item={photo} elementLabel={elementLabel} compact />
                  ))}
                </div>
              )}
              {viewerData.kind === 'pair' && (
                <div className="photo-viewer-pair">
                  {(['before', 'after'] as const).map(stageKey => {
                    const photo = stageKey === 'before' ? viewerData.pair.before : viewerData.pair.after;
                    return (
                      <div className="photo-viewer-slot" key={stageKey}>
                        <span className={`photo-stage ${stageKey}`}>{PHOTO_STAGE_LABELS[stageKey]}</span>
                        {photo ? (
                          <>
                            <img
                              src={`data:${photo.attachment.mimeType};base64,${photo.attachment.dataBase64}`}
                              alt={`${PHOTO_STAGE_LABELS[stageKey]}: ${viewerData.title}`}
                            />
                            <small>{fmtDateTime(photo.meta.capturedAt)}</small>
                            {photo.meta.geo && <small><MapPin size={12} /> {formatPhotoGeo(photo.meta.geo)}</small>}
                          </>
                        ) : (
                          <div className="photo-pair-empty">Фото ещё не добавлено</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {viewerData.kind === 'photo' && (
                <div className="photo-viewer-single">
                  <img
                    src={`data:${viewerData.item.attachment.mimeType};base64,${viewerData.item.attachment.dataBase64}`}
                    alt={viewerData.item.attachment.fileName}
                  />
                  <div className="photo-viewer-meta">
                    <b>{viewerData.item.album}</b>
                    <small>{fmtDateTime(viewerData.item.meta.capturedAt)}</small>
                    {viewerData.item.meta.axis && <small>Ось: {viewerData.item.meta.axis}</small>}
                    {viewerData.item.meta.level && <small>{levelText(viewerData.item.meta.level)}</small>}
                    {viewerData.item.meta.elementId && elementLabel(viewerData.item.meta.elementId) && (
                      <small>Элемент: {elementLabel(viewerData.item.meta.elementId)}</small>
                    )}
                    {viewerData.item.meta.stage && (
                      <span className={`photo-stage ${viewerData.item.meta.stage}`}>
                        {PHOTO_STAGE_LABELS[viewerData.item.meta.stage]}
                      </span>
                    )}
                    {viewerData.item.meta.geo && (
                      <small className="photo-geo"><MapPin size={12} /> {formatPhotoGeo(viewerData.item.meta.geo)}</small>
                    )}
                    {viewerData.item.meta.comment && <p className="muted-copy">{viewerData.item.meta.comment}</p>}
                    {viewerData.item.meta.author && <small>Автор: {viewerData.item.meta.author}</small>}
                  </div>
                </div>
              )}
            </div>
            <div className="section-actions photo-viewer-actions">
              <button type="button" className="secondary-button compact-button" onClick={() => setViewer(null)}>
                <X size={14} /> Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
