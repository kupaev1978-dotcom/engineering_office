import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Camera,
  ChevronRight,
  Database,
  FolderArchive,
  HardDrive,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { ProjectRegistry } from '../../core/projects/model';
import type { FieldAttachment } from '../../core/pto/model';
import { countLabel } from '../../core/units/model';
import {
  evaluateStorageQuota,
  formatStorageBytes,
  type StorageAudit,
} from '../../core/storage/storageAudit';
import { exportProjectPackage } from '../../infrastructure/backup/projectExchange';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import {
  compressProjectPhotos,
  deleteProjectAttachments,
  loadStorageAudit,
  readBrowserStorageEstimate,
} from '../../infrastructure/storage/storageService';
import { useAppNav } from '../navigation/AppNav';
import { NextStepHint } from '../shared/NextStepHint';

const OWNER_KIND_LABELS: Record<FieldAttachment['ownerKind'], string> = {
  inspection: 'Осмотр / замечание',
  element: 'Элемент',
  batch: 'Партия / паспорт',
  act: 'Акт',
  drawing: 'Чертёж',
  scheme: 'Схема',
  photo: 'Фотофиксация',
  plan: 'План',
};

function formatStoredDate(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('ru-RU');
}

/** Экран «Хранилище»: объём вложений по объектам, квота браузера и разгрузка базы. */
export function StorageWorkspace({
  registry,
  activeProjectId,
  storageEstimate,
  onDataChanged,
  onNotify,
}: {
  registry: ProjectRegistry;
  activeProjectId: string;
  storageEstimate: { usage?: number; quota?: number } | null;
  onDataChanged: () => void;
  onNotify: (message: string) => void;
}) {
  const nav = useAppNav();
  const [audit, setAudit] = useState<StorageAudit | null>(null);
  const [estimate, setEstimate] = useState(storageEstimate);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'compress' | 'export' | 'delete'>('');
  const [selectedProjectId, setSelectedProjectId] = useState(activeProjectId || registry.projects[0]?.id || '');

  useEffect(() => {
    setEstimate(storageEstimate);
  }, [storageEstimate]);

  useEffect(() => {
    if (!activeProjectId) return;
    setSelectedProjectId(activeProjectId);
  }, [activeProjectId]);

  useEffect(() => {
    setSelectedProjectId(current => (
      current && registry.projects.some(project => project.id === current)
        ? current
        : (registry.projects[0]?.id ?? '')
    ));
  }, [registry.projects]);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const next = await loadStorageAudit(registry.projects);
      setAudit(next);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось оценить объём хранилища.');
    } finally {
      setLoading(false);
    }
  }, [registry.projects]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const refreshAfterChange = async () => {
    await reload();
    const nextEstimate = await readBrowserStorageEstimate();
    if (nextEstimate) setEstimate(nextEstimate);
    onDataChanged();
  };

  const quota = useMemo(
    () => evaluateStorageQuota(estimate, audit?.totals.totalBytes ?? 0),
    [estimate, audit],
  );
  const selectedUsage = audit?.projects.find(item => item.projectId === selectedProjectId) ?? null;

  const runCompress = async () => {
    if (!selectedProjectId) return;
    setBusy('compress');
    try {
      const result = await compressProjectPhotos(selectedProjectId);
      await refreshAfterChange();
      if (result.compressed > 0) {
        onNotify(`Фотографии сжаты: ${result.compressed} из ${result.eligible}, освобождено ${formatStorageBytes(result.savedBytes)}.`);
      } else if (result.eligible === 0) {
        onNotify('Крупных фотографий для сжатия нет — снимки уже компактные.');
      } else {
        onNotify('Сжать сильнее не удалось: фотографии уже сжаты.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Не удалось сжать фотографии.');
    } finally {
      setBusy('');
    }
  };

  const runExport = async () => {
    if (!selectedProjectId) return;
    const project = registry.projects.find(item => item.id === selectedProjectId);
    if (!project) return;
    setBusy('export');
    try {
      const pkg = await exportProjectPackage(registry, selectedProjectId);
      const outcome = await deliverExportFile(pkg.blob, pkg.fileName, false, `Архив проекта ${project.name}`);
      onNotify(outcome === 'cancelled'
        ? 'Выгрузка архива отменена.'
        : `Архив проекта «${project.name}» выгружен: ${pkg.fileName}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Не удалось выгрузить архив проекта.');
    } finally {
      setBusy('');
    }
  };

  const runDelete = async () => {
    if (!selectedProjectId || !selectedUsage) return;
    if (selectedUsage.attachmentsCount === 0) {
      onNotify('У выбранного объекта нет вложений.');
      return;
    }
    const project = registry.projects.find(item => item.id === selectedProjectId);
    const label = project ? `${project.code} · ${project.name}` : 'объекта';
    const attachmentsBytes = selectedUsage.photosBytes + selectedUsage.scansBytes;
    const confirmed = window.confirm(
      `Удалить все вложения объекта «${label}»?\n\nФайлов: ${selectedUsage.attachmentsCount} (${formatStorageBytes(attachmentsBytes)}).\n`
      + 'Записи, акты, ВОР и журналы сохранятся — удалятся только фото, сканы, планы и схемы. '
      + 'Сначала выгрузите архив, если файлы ещё нужны.',
    );
    if (!confirmed) return;
    setBusy('delete');
    try {
      const result = await deleteProjectAttachments(selectedProjectId);
      await refreshAfterChange();
      onNotify(result.deletedCount > 0
        ? `Вложения объекта удалены: ${result.deletedCount} файлов, освобождено ${formatStorageBytes(result.freedBytes)}.`
        : 'У объекта не было вложений.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Не удалось удалить вложения объекта.');
    } finally {
      setBusy('');
    }
  };

  const percentValue = quota.percent !== null ? Math.min(100, Math.max(0, quota.percent)) : 0;
  const quotaTone = quota.level === 'critical' ? 'danger' : quota.level === 'warning' || quota.level === 'notice' ? 'warning' : 'verified';
  const progressColor = quota.level === 'critical'
    ? 'linear-gradient(90deg, #f59e0b, #ef4444)'
    : quota.level === 'warning'
      ? 'linear-gradient(90deg, #38bdf8, #f59e0b)'
      : 'linear-gradient(90deg, #38bdf8, #22c55e)';

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="page-heading">
        <div>
          <div className="breadcrumb">Рабочее пространство <ChevronRight size={13} /> Хранилище</div>
          <h1>Хранилище</h1>
          <p>Объём фото, сканов, шаблонов и расчётов по объектам, свободное место браузера и разгрузка локальной базы.</p>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={loading || busy !== ''}
          onClick={() => void reload()}
        >
          <RefreshCw size={15} /> Обновить
        </button>
      </div>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">КВОТА БРАУЗЕРА</span>
            <h3>{quota.title}</h3>
            <p className="muted-copy">{quota.message}</p>
          </div>
          <span className={`status-pill ${quotaTone}`}>
            {quota.percent !== null ? `${Math.round(quota.percent)}%` : 'Нет оценки'}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Заполнение квоты браузера"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percentValue)}
          style={{ height: 8, borderRadius: 4, background: 'var(--border-subtle, #334155)', overflow: 'hidden', margin: '10px 0 12px' }}
        >
          <div style={{ width: `${percentValue}%`, height: '100%', background: progressColor }} />
        </div>
        {quota.level === 'warning' || quota.level === 'critical' ? (
          <div className="info-banner" style={{ borderColor: quota.level === 'critical' ? '#ef4444' : '#f59e0b' }}>
            <b>Пора разгрузить базу.</b>
            <div className="muted-copy" style={{ marginTop: 4 }}>{quota.advice}</div>
          </div>
        ) : (
          <p className="muted-copy">Что очистить: {quota.advice}</p>
        )}
      </section>

      {error && (
        <div className="info-banner">
          <b>Не удалось оценить хранилище.</b> {error}
        </div>
      )}

      {loading && !audit ? (
        <div className="surface-card storage-loading">Считаем объём вложений и расчётов…</div>
      ) : audit && (
        <>
          <div className="metric-grid">
            <div className="metric-card">
              <span>Занято браузером</span>
              <b>{formatStorageBytes(quota.usedBytes)}</b>
              <small>{quota.quotaBytes !== null ? `Из ${formatStorageBytes(quota.quotaBytes)} квоты` : 'Оценка квоты недоступна'}</small>
            </div>
            <div className="metric-card">
              <span>Свободно</span>
              <b>{quota.freeBytes !== null ? formatStorageBytes(quota.freeBytes) : '—'}</b>
              <small>Доступно для новых файлов</small>
            </div>
            <div className="metric-card">
              <span>Фото</span>
              <b>{formatStorageBytes(audit.totals.photosBytes)}</b>
              <small>{audit.totals.photosCount} шт. · снимки площадки</small>
            </div>
            <div className="metric-card">
              <span>Сканы и документы</span>
              <b>{formatStorageBytes(audit.totals.scansBytes)}</b>
              <small>{audit.totals.scansCount} шт. · паспорта, акты, планы, схемы</small>
            </div>
            <div className="metric-card">
              <span>Шаблоны</span>
              <b>{formatStorageBytes(audit.totals.templatesBytes)}</b>
              <small>{countLabel(audit.totals.templatesCount, 'запись', 'записи', 'записей')} · ТТК и шаблоны документов</small>
            </div>
            <div className="metric-card">
              <span>Расчёты</span>
              <b>{formatStorageBytes(audit.totals.calculationsBytes)}</b>
              <small>{countLabel(audit.totals.calculationsCount, 'задача', 'задачи', 'задач')} с ревизиями</small>
            </div>
          </div>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">ОБЪЁМ ПО ОБЪЕКТАМ</span>
                <h3>Объём данных по объектам — {countLabel(audit.projects.length, 'объект', 'объекта', 'объектов')}</h3>
              </div>
              <Database size={18} />
            </div>
            {audit.projects.length === 0 ? (
              <NextStepHint title="Данных пока нет">
                Создайте проект и добавьте вложения — здесь появится объём по каждому объекту.
              </NextStepHint>
            ) : (
              <div className="table-wrap" style={{ marginTop: 10 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Объект</th>
                      <th>Фото</th>
                      <th>Сканы</th>
                      <th>Шаблоны</th>
                      <th>Расчёты</th>
                      <th>Итого</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.projects.map(item => (
                      <tr
                        key={item.projectId || 'no-project'}
                        style={{ background: item.projectId === selectedProjectId ? 'rgba(56,189,248,0.08)' : undefined }}
                      >
                        <td>
                          <b>{item.code}</b> · {item.name}
                          {item.attachmentsCount > 0 && (
                            <small className="muted-copy" style={{ display: 'block' }}>Вложений: {item.attachmentsCount}</small>
                          )}
                        </td>
                        <td>{formatStorageBytes(item.photosBytes)}</td>
                        <td>{formatStorageBytes(item.scansBytes)}</td>
                        <td>{formatStorageBytes(item.templatesBytes)}</td>
                        <td>{formatStorageBytes(item.calculationsBytes)}</td>
                        <td><b>{formatStorageBytes(item.totalBytes)}</b></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">РАЗГРУЗКА БАЗЫ</span>
                <h3>Действия по выбранному объекту</h3>
                <p className="muted-copy">
                  Освободите место в локальной базе: сожмите фотографии, выгрузите проект архивом и удалите его вложения.
                </p>
              </div>
              <HardDrive size={18} />
            </div>
            {registry.projects.length === 0 ? (
              <NextStepHint
                title="Проектов пока нет"
                actionLabel="Открыть проекты"
                onAction={() => nav.go('projects')}
              >
                Создайте проект или возьмите стартовый набор — после работы с вложениями здесь появятся действия по разгрузке.
              </NextStepHint>
            ) : (
              <>
                <div className="form-grid" style={{ marginBottom: 12 }}>
                  <label className="form-wide">Объект
                    <select
                      value={selectedProjectId}
                      disabled={busy !== ''}
                      onChange={event => setSelectedProjectId(event.target.value)}
                    >
                      {registry.projects.map(project => (
                        <option key={project.id} value={project.id}>{project.code} · {project.name}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {selectedUsage && (
                  <p className="muted-copy" style={{ marginBottom: 10 }}>
                    Вложений: {selectedUsage.attachmentsCount} · фото: {selectedUsage.photosCount} ({formatStorageBytes(selectedUsage.photosBytes)})
                    {' · '}сканов: {selectedUsage.scansCount} ({formatStorageBytes(selectedUsage.scansBytes)})
                    {' · '}всего по объекту: {formatStorageBytes(selectedUsage.totalBytes)}.
                  </p>
                )}
                <div className="section-actions">
                  <button
                    type="button"
                    className="primary-button"
                    disabled={busy !== '' || !selectedProjectId}
                    onClick={() => void runCompress()}
                  >
                    <Camera size={15} /> {busy === 'compress' ? 'Сжатие…' : 'Сжать фотографии'}
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy !== '' || !selectedProjectId}
                    onClick={() => void runExport()}
                  >
                    <Archive size={15} /> {busy === 'export' ? 'Сборка архива…' : 'Выгрузить архивом'}
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy !== '' || !selectedProjectId || !selectedUsage || selectedUsage.attachmentsCount === 0}
                    onClick={() => void runDelete()}
                  >
                    <Trash2 size={15} /> {busy === 'delete' ? 'Удаление…' : 'Удалить вложения объекта'}
                  </button>
                </div>
                <div className="info-banner" style={{ marginTop: 12 }}>
                  <b>Что очистить:</b> сжатие уменьшает фотографии до 1200 px и пересобирает их в JPEG; удаление вложений убирает
                  фото, сканы, планы и схемы объекта, но оставляет ВОР, акты и журналы. Архив — ZIP-пакет проекта со всеми данными
                  и файлами: сначала выгрузите его, затем удаляйте вложения.
                  <div className="section-actions" style={{ marginTop: 8 }}>
                    <button type="button" className="text-button" onClick={() => nav.go('calculations')}>
                      Удалить лишние расчёты в разделе «Расчёты» <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">САМЫЕ БОЛЬШИЕ ВЛОЖЕНИЯ</span>
                <h3>Топ файлов по размеру — {audit.largestAttachments.length}</h3>
              </div>
              <FolderArchive size={18} />
            </div>
            {audit.largestAttachments.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 8 }}>
                Вложений пока нет — фото, сканы и планы появятся здесь по мере работы.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                {audit.largestAttachments.map(attachment => (
                  <div
                    key={attachment.id}
                    className="load-case-detail"
                    style={{ padding: 10, borderRadius: 10, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}
                  >
                    <span className={`status-pill ${attachment.isPhoto ? 'verified' : 'warning'}`}>
                      {attachment.isPhoto ? 'Фото' : 'Скан'}
                    </span>
                    <div style={{ flex: 1, minWidth: 190 }}>
                      <b style={{ wordBreak: 'break-word' }}>{attachment.fileName}</b>
                      <small className="muted-copy" style={{ display: 'block' }}>
                        {attachment.projectCode} · {OWNER_KIND_LABELS[attachment.ownerKind]} · {formatStoredDate(attachment.createdAt)}
                      </small>
                    </div>
                    <b>{formatStorageBytes(attachment.sizeBytes)}</b>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
