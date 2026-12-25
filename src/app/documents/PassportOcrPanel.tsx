import { useEffect, useRef, useState } from 'react';
import { Camera, FileText, PackageCheck, Plus, Trash2 } from 'lucide-react';
import type { ConstructionElement } from '../../core/projects/model';
import { WORK_UNIT_LABELS, type FieldAttachment, type WorkUnitLabel } from '../../core/pto/model';
import {
  buildBatchFromPassport,
  buildInputControlInspectionFromPassport,
  parsePassportText,
  type PassportExtract,
  type PassportFieldKey,
} from '../../core/pto/passportOcr';
import { BATCH_STATUS_LABELS, validateMaterialBatch, type MaterialBatchStatus } from '../../core/pto/workLogs';
import { recognizePassportText } from '../../infrastructure/ocr/passportOcr';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { bytesToBase64, compressSiteImage, sha256Hex } from '../../infrastructure/media/imageCompression';

const uid = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();
const todayIso = () => new Date().toISOString().slice(0, 10);

function parseOptionalNumber(raw: string): number | null {
  const clean = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!clean) return null;
  const value = Number(clean);
  return Number.isFinite(value) ? value : null;
}

function ConfidenceBadge({ status }: { status: 'found' | 'missing' | undefined }) {
  if (!status) return null;
  return (
    <small className="muted-copy" style={{ marginLeft: 6 }}>
      {status === 'found' ? '✓ распознано' : '⚠ проверить'}
    </small>
  );
}

/** Экран «OCR паспортов»: фото паспорта/сертификата → поля → партия ЖВК и запись входного контроля. */
export function PassportOcrPanel({
  projectId,
  projectName,
  elements,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  elements: ConstructionElement[];
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [endpointUrl, setEndpointUrl] = useState('');
  const [token, setToken] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [ocrText, setOcrText] = useState('');
  const [extract, setExtract] = useState<PassportExtract | null>(null);
  const [source, setSource] = useState<'' | 'native' | 'endpoint' | 'manual'>('');
  const [busy, setBusy] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    materialName: '',
    supplier: '',
    batchNumber: '',
    invoiceRef: '',
    deliveryDate: todayIso(),
    quantity: '',
    unitLabel: 'м³' as WorkUnitLabel,
    targetClass: '',
    standard: '',
    strength7d: '',
    strength28d: '',
    elementId: '',
    status: 'pending' as MaterialBatchStatus,
    note: '',
  });

  useEffect(() => {
    try {
      setEndpointUrl(window.localStorage.getItem('eo-ocr-endpoint') ?? '');
      setToken(window.localStorage.getItem('eo-ocr-token') ?? '');
    } catch { /* localStorage недоступен */ }
  }, []);

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => { URL.revokeObjectURL(url); };
  }, [file]);

  const patchOcrConfig = (patch: { url?: string; token?: string }) => {
    if (patch.url !== undefined) {
      setEndpointUrl(patch.url);
      try { window.localStorage.setItem('eo-ocr-endpoint', patch.url); } catch { /* ignore */ }
    }
    if (patch.token !== undefined) {
      setToken(patch.token);
      try { window.localStorage.setItem('eo-ocr-token', patch.token); } catch { /* ignore */ }
    }
  };

  const patchForm = (patch: Partial<typeof form>) => setForm(previous => ({ ...previous, ...patch }));

  const applyExtract = (parsed: PassportExtract) => {
    setExtract(parsed);
    setForm(previous => ({
      ...previous,
      materialName: parsed.materialName || previous.materialName,
      supplier: parsed.supplier || parsed.manufacturer || previous.supplier,
      batchNumber: parsed.batchNumber || previous.batchNumber,
      invoiceRef: parsed.documentNumber || previous.invoiceRef,
      deliveryDate: parsed.deliveryDate || parsed.issueDate || previous.deliveryDate,
      quantity: parsed.quantity !== null ? String(parsed.quantity) : previous.quantity,
      unitLabel: parsed.unitLabel ?? previous.unitLabel,
      targetClass: parsed.targetClass || previous.targetClass,
      standard: parsed.standard || previous.standard,
      strength7d: parsed.strength7dMPa !== null ? String(parsed.strength7dMPa) : previous.strength7d,
      strength28d: parsed.strength28dMPa !== null ? String(parsed.strength28dMPa) : previous.strength28d,
    }));
  };

  const parseFields = (textOverride?: string) => {
    const text = textOverride ?? ocrText;
    if (!text.trim()) {
      onNotify('Вставьте текст паспорта или сначала распознайте фото.');
      return null;
    }
    const parsed = parsePassportText(text);
    applyExtract(parsed);
    setSource(previous => previous || 'manual');
    const found = Object.values(parsed.confidence).filter(value => value === 'found').length;
    onNotify(`Поля разобраны: найдено ${found} из ${Object.keys(parsed.confidence).length}.${parsed.warnings.length ? ` ${parsed.warnings[0]}` : ''}`);
    return parsed;
  };

  const runOcr = async () => {
    if (!file) {
      onNotify('Сначала сделайте фото или выберите изображение паспорта.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      onNotify('Фото больше 12 МБ — уменьшите изображение или сделайте снимок заново.');
      return;
    }
    setBusy(true);
    try {
      const result = await recognizePassportText({ file, endpointUrl, token });
      setOcrText(result.text);
      setSource(result.source);
      const parsed = parsePassportText(result.text);
      applyExtract(parsed);
      const found = Object.values(parsed.confidence).filter(value => value === 'found').length;
      onNotify(`Текст распознан (${result.source === 'native' ? 'встроенный OCR' : 'OCR-сервис'}). Найдено полей: ${found} из ${Object.keys(parsed.confidence).length}.${parsed.warnings[0] ? ` ${parsed.warnings[0]}` : ''}`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось распознать текст паспорта.');
    } finally {
      setBusy(false);
    }
  };

  const resetForm = () => {
    setFile(null);
    setOcrText('');
    setExtract(null);
    setSource('');
    setForm({
      materialName: '',
      supplier: '',
      batchNumber: '',
      invoiceRef: '',
      deliveryDate: todayIso(),
      quantity: '',
      unitLabel: 'м³',
      targetClass: '',
      standard: '',
      strength7d: '',
      strength28d: '',
      elementId: '',
      status: 'pending',
      note: '',
    });
    if (photoRef.current) photoRef.current.value = '';
  };

  const saveAll = async () => {
    if (!projectId) {
      onNotify('Сначала выберите проект.');
      return;
    }
    const base = extract ?? (ocrText.trim() ? parsePassportText(ocrText) : parsePassportText(''));
    const effectiveExtract: PassportExtract = {
      ...base,
      standard: form.standard.trim() || base.standard,
      documentNumber: form.invoiceRef.trim() || base.documentNumber,
    };
    const batch = buildBatchFromPassport(effectiveExtract, {
      projectId,
      elementId: form.elementId || null,
      status: form.status,
      materialName: form.materialName,
      supplier: form.supplier,
      batchNumber: form.batchNumber,
      invoiceRef: form.invoiceRef,
      deliveryDate: form.deliveryDate,
      quantity: Number(form.quantity.trim().replace(/\s+/g, '').replace(',', '.')),
      unitLabel: form.unitLabel,
      targetClass: form.targetClass,
      strength7dMPa: parseOptionalNumber(form.strength7d),
      strength28dMPa: parseOptionalNumber(form.strength28d),
      note: form.note,
    });
    const validation = validateMaterialBatch(batch);
    if (!validation.valid) {
      onNotify(validation.errors.join(' '));
      return;
    }
    setBusy(true);
    try {
      let photoAttachmentId: string | null = null;
      if (file) {
        const compressed = await compressSiteImage(file, 1800);
        const now = stamp();
        const attachment: FieldAttachment = {
          id: uid(),
          projectId,
          ownerKind: 'batch',
          ownerId: batch.id,
          fileName: compressed.fileName,
          mimeType: compressed.mimeType,
          sizeBytes: compressed.bytes.length,
          sha256: await sha256Hex(compressed.bytes),
          dataBase64: bytesToBase64(compressed.bytes),
          createdAt: now,
          photo: {
            capturedAt: now,
            album: 'Входной контроль',
            axis: batch.materialName,
            comment: `Паспорт: ${batch.batchNumber || batch.invoiceRef || '—'}`,
            source: 'file',
          },
        };
        await ptoRepository.saveAttachment(attachment);
        photoAttachmentId = attachment.id;
      }
      const element = elements.find(item => item.id === batch.elementId);
      const inspection = buildInputControlInspectionFromPassport({
        projectId,
        batch,
        extract: effectiveExtract,
        elementLabel: element ? `${element.code} · ${element.name}` : undefined,
        photoAttachmentId,
        responsible: 'Стройконтроль / инженер ПТО',
      });
      await ptoRepository.saveBatch(batch);
      await ptoRepository.saveInspection(inspection);
      await onChanged?.();
      onNotify(`Партия «${batch.materialName}» (${batch.quantity} ${batch.unitLabel}) сохранена в ЖВК, создана запись входного контроля.`);
      resetForm();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить партию по паспорту.');
    } finally {
      setBusy(false);
    }
  };

  if (!projectId) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">OCR ПАСПОРТОВ И СЕРТИФИКАТОВ</span>
            <h3>Фото паспорта → поля → партия ЖВК и входной контроль</h3>
          </div>
          <Camera size={19} />
        </div>
        <p className="muted-copy" style={{ marginTop: 10 }}>
          Выберите проект — распознанные партии и записи входного контроля сохраняются по проекту.
        </p>
      </section>
    );
  }

  const badge = (key: PassportFieldKey) => extract?.confidence[key];
  const projectElements = elements.filter(element => element.projectId === projectId);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">OCR ПАСПОРТОВ · ВХОДНОЙ КОНТРОЛЬ</span>
            <h3>Распознавание паспорта или сертификата по фото</h3>
            <p className="muted-copy">
              Проект «{projectName}». Сфотографируйте паспорт качества / сертификат: встроенный OCR (если поддерживается
              браузером) или настроенный OCR-сервис извлечёт текст, а приложение разберёт марку, ГОСТ/ТУ, партию, дату
              и количество. На iPhone можно также скопировать текст через «Живой текст» и вставить его в поле ниже.
            </p>
          </div>
          <PackageCheck size={19} />
        </div>
        <div className="form-grid" style={{ marginTop: 10 }}>
          <label className="form-wide">
            URL OCR-сервиса (POST изображения, ответ — текст или JSON с полем text/ParsedResults)
            <input
              value={endpointUrl}
              onChange={event => patchOcrConfig({ url: event.target.value })}
              placeholder="https://ocr.example.ru/api/recognize"
            />
          </label>
          <label>
            Токен OCR-сервиса (Bearer, опционально)
            <input
              value={token}
              onChange={event => patchOcrConfig({ token: event.target.value })}
              placeholder="Ключ доступа"
              autoComplete="off"
            />
          </label>
        </div>
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="primary-button" onClick={() => photoRef.current?.click()}>
            <Camera size={15} /> Фото паспорта (камера / галерея)
          </button>
          <input
            ref={photoRef}
            type="file"
            accept="image/*"
            hidden
            onChange={event => {
              const picked = event.target.files?.[0] ?? null;
              setFile(picked);
              setExtract(null);
              setSource('');
            }}
          />
          <button type="button" className="secondary-button" disabled={busy || !file} onClick={() => void runOcr()}>
            <FileText size={15} /> {busy ? 'Распознавание…' : 'Распознать текст'}
          </button>
          {file && (
            <button type="button" className="secondary-button" onClick={resetForm}>
              <Trash2 size={14} /> Очистить
            </button>
          )}
          <span className="muted-copy">
            {source === 'native' && 'Источник текста: встроенный OCR устройства.'}
            {source === 'endpoint' && 'Источник текста: OCR-сервис.'}
            {source === 'manual' && 'Источник текста: вставленный вручную текст.'}
          </span>
        </div>
        {(previewUrl || ocrText) && (
          <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
            {previewUrl && (
              <div>
                <span className="kicker">ФОТО ПАСПОРТА</span>
                <img
                  src={previewUrl}
                  alt="Фото паспорта"
                  style={{ display: 'block', maxWidth: '100%', maxHeight: 280, borderRadius: 10, marginTop: 6, border: '1px solid var(--border-subtle)' }}
                />
              </div>
            )}
            <label className="form-wide">
              Текст паспорта (распознанный или вставленный из «Живого текста»)
              <textarea rows={6} value={ocrText} onChange={event => setOcrText(event.target.value)} placeholder="Вставьте сюда текст паспорта или нажмите «Распознать текст»…" />
            </label>
            <div className="section-actions">
              <button type="button" className="secondary-button" disabled={!ocrText.trim()} onClick={() => parseFields()}>
                <FileText size={14} /> Разобрать текст в поля
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ПОЛЯ ПАРТИИ И ВХОДНОГО КОНТРОЛЯ</span>
            <h3>Проверьте распознанные данные перед сохранением</h3>
          </div>
          <PackageCheck size={18} />
        </div>
        {extract && extract.warnings.length > 0 && (
          <div className="info-banner" style={{ marginTop: 10 }}>
            <b>Проверьте поля ({extract.warnings.length}):</b>
            <ul style={{ margin: '6px 0 0 18px' }}>
              {extract.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
            </ul>
          </div>
        )}
        <div className="form-grid" style={{ marginTop: 12 }}>
          <label className="form-wide">
            Материал / изделие <ConfidenceBadge status={badge('materialName')} />
            <input value={form.materialName} onChange={event => patchForm({ materialName: event.target.value })} placeholder="Бетонная смесь БСГ B25 П4" />
          </label>
          <label>
            Поставщик / изготовитель <ConfidenceBadge status={badge('supplier')} />
            <input value={form.supplier} onChange={event => patchForm({ supplier: event.target.value })} placeholder="ООО «БетонСтрой»" />
          </label>
          <label>
            № партии / плавки <ConfidenceBadge status={badge('batchNumber')} />
            <input value={form.batchNumber} onChange={event => patchForm({ batchNumber: event.target.value })} placeholder="П-114" />
          </label>
          <label>
            Паспорт / сертификат № <ConfidenceBadge status={badge('documentNumber')} />
            <input value={form.invoiceRef} onChange={event => patchForm({ invoiceRef: event.target.value })} placeholder="118" />
          </label>
          <label>
            ГОСТ / ТУ <ConfidenceBadge status={badge('standard')} />
            <input value={form.standard} onChange={event => patchForm({ standard: event.target.value })} placeholder="ГОСТ 7473-2010" />
          </label>
          <label>
            Дата поставки <ConfidenceBadge status={badge('date')} />
            <input type="date" value={form.deliveryDate} onChange={event => patchForm({ deliveryDate: event.target.value })} />
          </label>
          <label>
            Количество <ConfidenceBadge status={badge('quantity')} />
            <input inputMode="decimal" value={form.quantity} onChange={event => patchForm({ quantity: event.target.value })} placeholder="18" />
          </label>
          <label>
            Ед. изм. <ConfidenceBadge status={badge('unitLabel')} />
            <select value={form.unitLabel} onChange={event => patchForm({ unitLabel: event.target.value as WorkUnitLabel })}>
              {WORK_UNIT_LABELS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
            </select>
          </label>
          <label>
            Марка / класс <ConfidenceBadge status={badge('targetClass')} />
            <input value={form.targetClass} onChange={event => patchForm({ targetClass: event.target.value })} placeholder="B25 W6 F150 / А500С" />
          </label>
          <label>
            Прочность 7 сут, МПа
            <input inputMode="decimal" value={form.strength7d} onChange={event => patchForm({ strength7d: event.target.value })} placeholder="опционально" />
          </label>
          <label>
            Прочность 28 сут, МПа
            <input inputMode="decimal" value={form.strength28d} onChange={event => patchForm({ strength28d: event.target.value })} placeholder="опционально" />
          </label>
          <label>
            Статус входного контроля
            <select value={form.status} onChange={event => patchForm({ status: event.target.value as MaterialBatchStatus })}>
              {Object.entries(BATCH_STATUS_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
          <label>
            Элемент проекта
            <select value={form.elementId} onChange={event => patchForm({ elementId: event.target.value })}>
              <option value="">Без привязки</option>
              {projectElements.map(element => <option key={element.id} value={element.id}>{element.code} · {element.name}</option>)}
            </select>
          </label>
          <label className="form-wide">
            Примечание
            <input value={form.note} onChange={event => patchForm({ note: event.target.value })} />
          </label>
        </div>
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="primary-button" disabled={busy || !form.materialName.trim() || !form.quantity.trim()} onClick={() => void saveAll()}>
            <Plus size={15} /> Создать партию ЖВК и входной контроль
          </button>
          <span className="muted-copy">
            Будут созданы: партия в реестре «Входной контроль», запись входного контроля в журнале и вложение фото паспорта к партии.
          </span>
        </div>
      </section>
    </div>
  );
}
