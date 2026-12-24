import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Copy, QrCode, Radio, Send, Wifi, X } from 'lucide-react';
import type { ProjectRegistry } from '../core/projects/model';
import { exportProjectPackage, mergeProjectPackage } from '../infrastructure/backup/projectExchange';
import { generateQrMatrix, qrMatrixToSvgDataUrl } from '../infrastructure/p2p/qrCode';
import { openP2pReceiverSession, openP2pSenderSession, type P2pSenderSession } from '../infrastructure/p2p/webrtcSync';

interface BrowserBarcodeDetector {
  detect: (src: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

export function P2pSyncPanel({
  registry,
  selectedProjectId,
  onNotify,
  onProjectMerged,
}: {
  registry: ProjectRegistry;
  selectedProjectId: string;
  onNotify: (msg: string) => void;
  onProjectMerged: () => Promise<void>;
}) {
  const [role, setRole] = useState<'send' | 'receive'>('send');
  const [statusMsg, setStatusMsg] = useState('Офлайн-синхронизация между iPhone и ноутбуком в одной Wi-Fi / точке доступа без интернета.');
  const [progress, setProgress] = useState<number>(0);
  const [channelReady, setChannelReady] = useState(false);

  // Camera QR scanner state
  const [scanTarget, setScanTarget] = useState<'offer' | 'answer' | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Sender state
  const senderRef = useRef<P2pSenderSession | null>(null);
  const [offerToken, setOfferToken] = useState('');
  const [answerInput, setAnswerInput] = useState('');

  // Receiver state
  const receiverRef = useRef<{ close: () => void } | null>(null);
  const [offerInput, setOfferInput] = useState('');
  const [answerToken, setAnswerToken] = useState('');

  const stopCameraScan = () => {
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    setScanTarget(null);
  };

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach(t => t.stop());
  }, []);

  const startCameraScan = async (target: 'offer' | 'answer') => {
    const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BrowserBarcodeDetector }).BarcodeDetector;
    if (!DetectorCtor) {
      onNotify('В этом браузере нет встроенного BarcodeDetector. На iPhone наведите обычную камеру на QR-код, скопируйте строку EOP1 и вставьте ниже.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify('Нет доступа к камере браузера. Вставьте код EOP1 вручную.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setScanTarget(target);
      const detector = new DetectorCtor({ formats: ['qr_code'] });

      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      }, 60);

      const poll = async () => {
        if (!streamRef.current) return;
        const vid = videoRef.current;
        if (vid && vid.readyState >= 2) {
          try {
            const codes = await detector.detect(vid);
            const hit = codes.find(c => c.rawValue && c.rawValue.startsWith('EOP1:'));
            if (hit?.rawValue) {
              if (target === 'offer') setOfferInput(hit.rawValue);
              else setAnswerInput(hit.rawValue);
              stopCameraScan();
              onNotify('QR-код WebRTC распознан!');
              return;
            }
          } catch { /* ignore frame error */ }
        }
        if (streamRef.current) window.setTimeout(() => void poll(), 350);
      };
      window.setTimeout(() => void poll(), 400);
    } catch {
      stopCameraScan();
      onNotify('Камера недоступна или доступ отклонён. Вставьте код EOP1 текстом.');
    }
  };

  const offerQrUrl = useMemo(() => {
    if (!offerToken) return '';
    try { return qrMatrixToSvgDataUrl(generateQrMatrix(offerToken)); } catch { return ''; }
  }, [offerToken]);

  const answerQrUrl = useMemo(() => {
    if (!answerToken) return '';
    try { return qrMatrixToSvgDataUrl(generateQrMatrix(answerToken)); } catch { return ''; }
  }, [answerToken]);

  const startSender = async () => {
    senderRef.current?.close();
    setChannelReady(false);
    setProgress(0);
    try {
      const session = await openP2pSenderSession(
        () => setChannelReady(true),
        msg => setStatusMsg(msg),
      );
      senderRef.current = session;
      setOfferToken(session.offerToken);
      setStatusMsg('Шаг 1: покажите этот QR-код (или скопируйте строку EOP1) принимающему устройству.');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Не удалось запустить WebRTC.');
    }
  };

  const applyAnswer = async () => {
    if (!senderRef.current || !answerInput.trim()) return;
    try {
      await senderRef.current.applyAnswer(answerInput.trim());
      setStatusMsg('Ответ принят — устанавливаем прямой канал…');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Неверный ответ Answer.');
    }
  };

  const sendProjectNow = async () => {
    if (!senderRef.current || !selectedProjectId) return;
    try {
      const pkg = await exportProjectPackage(registry, selectedProjectId);
      await senderRef.current.sendFileBlob(pkg.fileName, pkg.blob, pct => setProgress(pct));
      onNotify(`Пакет отправлен по P2P: ${pkg.fileName}`);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Ошибка P2P-передачи.');
    }
  };

  const acceptOffer = async () => {
    receiverRef.current?.close();
    setProgress(0);
    try {
      const rec = await openP2pReceiverSession(
        offerInput.trim(),
        pct => setProgress(pct),
        async ({ fileName, blob }) => {
          const rep = await mergeProjectPackage(blob);
          await onProjectMerged();
          onNotify(`Принято по P2P (${fileName}): +${rep.added} / обновлено ${rep.updated}`);
        },
        msg => setStatusMsg(msg),
      );
      receiverRef.current = rec;
      setAnswerToken(rec.answerToken);
      setStatusMsg('Шаг 2: покажите этот ответный QR-код (или скопируйте код EOP1) обратно отправителю.');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Не удалось обработать Offer.');
    }
  };

  const copyText = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      onNotify('Код скопирован в буфер обмена.');
    } catch {
      onNotify('Скопируйте код из поля вручную.');
    }
  };

  return (
    <section className="surface-card settings-section">
      <div className="card-title">
        <div>
          <span className="kicker">ПРЯМАЯ ПЕРЕБРОСКА БЕЗ ИНТЕРНЕТА (WEBRTC + QR-КОД)</span>
          <h3>Локальная синхронизация iPhone ↔ Ноутбук</h3>
        </div>
        <Wifi size={18} />
      </div>
      <p className="backup-description">{statusMsg}</p>

      <div className="section-actions" style={{ marginBottom: 12 }}>
        <button className={`secondary-button compact-button ${role === 'send' ? 'active' : ''}`} onClick={() => setRole('send')}><Send size={14} /> Отправить проект</button>
        <button className={`secondary-button compact-button ${role === 'receive' ? 'active' : ''}`} onClick={() => setRole('receive')}><Radio size={14} /> Принять проект</button>
      </div>

      {scanTarget && (
        <div className="info-banner" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <b>Наведите камеру на QR-код ({scanTarget === 'offer' ? 'Offer' : 'Answer'})</b>
            <button type="button" className="mini-icon-button" title="Остановить сканирование" aria-label="Остановить сканирование" onClick={stopCameraScan}><X size={15} /></button>
          </div>
          <video ref={videoRef} playsInline muted style={{ width: '100%', maxWidth: 320, borderRadius: 8 }} />
        </div>
      )}

      {role === 'send' ? (
        <div className="form-grid mobile-single-col">
          <div className="section-actions form-wide">
            <button className="primary-button" disabled={!selectedProjectId} onClick={() => void startSender()}><QrCode size={15} /> 1. Создать QR / код сеанса</button>
          </div>
          {offerToken && (
            <div className="form-wide" style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
              {offerQrUrl && <img src={offerQrUrl} alt="QR-код подключения WebRTC Offer" style={{ width: 170, height: 170, borderRadius: 8, background: '#fff', padding: 4 }} />}
              <div style={{ flex: 1, minWidth: 220 }}>
                <label>Код Offer (передайте принимающему устройству)<textarea rows={3} readOnly value={offerToken} /></label>
                <button className="secondary-button compact-button" style={{ marginTop: 6 }} onClick={() => void copyText(offerToken)}><Copy size={13} /> Скопировать Offer</button>
              </div>
            </div>
          )}
          {offerToken && (
            <>
              <label className="form-wide">2. Вставьте или отсканируйте ответный код Answer от получателя
                <textarea rows={2} value={answerInput} onChange={e => setAnswerInput(e.target.value)} placeholder="EOP1:..." />
              </label>
              <div className="section-actions form-wide">
                <button className="secondary-button" onClick={() => void startCameraScan('answer')}><Camera size={15} /> Сканировать Answer камерой</button>
                <button className="secondary-button" disabled={!answerInput.trim()} onClick={() => void applyAnswer()}>Подключить канал</button>
                <button className="primary-button" disabled={!channelReady || !selectedProjectId} onClick={() => void sendProjectNow()}>
                  <Send size={15} /> Передать проект по P2P
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="form-grid mobile-single-col">
          <label className="form-wide">1. Вставьте или отсканируйте код Offer с отправителя
            <textarea rows={2} value={offerInput} onChange={e => setOfferInput(e.target.value)} placeholder="EOP1:..." />
          </label>
          <div className="section-actions form-wide">
            <button className="secondary-button" onClick={() => void startCameraScan('offer')}><Camera size={15} /> Сканировать Offer камерой</button>
            <button className="primary-button" disabled={!offerInput.trim()} onClick={() => void acceptOffer()}><QrCode size={15} /> 2. Сформировать ответ Answer</button>
          </div>
          {answerToken && (
            <div className="form-wide" style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
              {answerQrUrl && <img src={answerQrUrl} alt="QR-код ответа WebRTC Answer" style={{ width: 170, height: 170, borderRadius: 8, background: '#fff', padding: 4 }} />}
              <div style={{ flex: 1, minWidth: 220 }}>
                <label>Код Answer (передайте обратно отправителю)<textarea rows={3} readOnly value={answerToken} /></label>
                <button className="secondary-button compact-button" style={{ marginTop: 6 }} onClick={() => void copyText(answerToken)}><Copy size={13} /> Скопировать Answer</button>
              </div>
            </div>
          )}
        </div>
      )}

      {progress > 0 && (
        <div style={{ marginTop: 12 }}>
          <small className="muted-copy">Прогресс P2P-передачи: {progress}%</small>
          <div style={{ height: 8, background: '#1e293b', borderRadius: 4, marginTop: 4, overflow: 'hidden' }}>
            <div style={{ width: `${progress}%`, height: '100%', background: '#38bdf8' }} />
          </div>
        </div>
      )}
    </section>
  );
}
