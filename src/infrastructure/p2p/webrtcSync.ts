import { base64ToBytes, bytesToBase64, sha256Hex } from '../media/imageCompression';

export interface CompactSignalPayload {
  v: 1;
  t: 'o' | 'a';
  u: string; // ice-ufrag
  p: string; // ice-pwd
  f: string; // fingerprint sha-256 hex
  s: 'actpass' | 'active' | 'passive';
  c: Array<[string, number, string, string]>; // [ip, port, proto, typ]
}

const toBase64Url = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = (b64: string) => {
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const std = b64.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return new TextDecoder().decode(base64ToBytes(std));
};

export function encodeCompactSignal(type: 'offer' | 'answer', sdp: string): string {
  const lines = sdp.split(/\r?\n/);
  let u = '';
  let p = '';
  let f = '';
  let s: CompactSignalPayload['s'] = type === 'offer' ? 'actpass' : 'active';
  const candidates: Array<[string, number, string, string]> = [];

  for (const line of lines) {
    if (line.startsWith('a=ice-ufrag:')) u = line.slice('a=ice-ufrag:'.length).trim();
    else if (line.startsWith('a=ice-pwd:')) p = line.slice('a=ice-pwd:'.length).trim();
    else if (line.startsWith('a=fingerprint:sha-256 ')) f = line.slice('a=fingerprint:sha-256 '.length).trim();
    else if (line.startsWith('a=setup:')) {
      const val = line.slice('a=setup:'.length).trim();
      if (val === 'actpass' || val === 'active' || val === 'passive') s = val;
    } else if (line.startsWith('a=candidate:')) {
      const parts = line.slice('a=candidate:'.length).trim().split(/\s+/);
      // foundation component proto priority ip port typ type ...
      if (parts.length >= 8 && parts[6] === 'typ') {
        const proto = parts[2].toLowerCase();
        const ip = parts[4];
        const port = Number(parts[5]);
        const typ = parts[7];
        if (proto === 'udp' && Number.isFinite(port) && !ip.endsWith('.local') && candidates.length < 4) {
          candidates.push([ip, port, proto, typ]);
        } else if (candidates.length === 0 && Number.isFinite(port)) {
          candidates.push([ip, port, proto, typ]);
        }
      }
    }
  }

  const payload: CompactSignalPayload = {
    v: 1,
    t: type === 'offer' ? 'o' : 'a',
    u,
    p,
    f,
    s,
    c: candidates,
  };
  return `EOP1:${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeCompactSignal(token: string): RTCSessionDescriptionInit {
  const trimmed = token.trim();
  if (!trimmed.startsWith('EOP1:')) {
    throw new Error('Неверный формат кода WebRTC. Ожидается строка вида EOP1:...');
  }
  let parsed: CompactSignalPayload;
  try {
    parsed = JSON.parse(fromBase64Url(trimmed.slice(5))) as CompactSignalPayload;
  } catch {
    throw new Error('Повреждённый код подключения WebRTC.');
  }
  if (parsed.v !== 1 || !parsed.u || !parsed.p || !parsed.f) {
    throw new Error('Код WebRTC не содержит обязательных параметров ICE/DTLS.');
  }
  const type: RTCSdpType = parsed.t === 'o' ? 'offer' : 'answer';
  const candLines = parsed.c.map((c, idx) =>
    `a=candidate:${idx + 1} 1 ${c[2]} 2122260223 ${c[0]} ${c[1]} typ ${c[3]} generation 0`,
  );
  const sdpLines = [
    'v=0',
    'o=- 1 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${parsed.u}`,
    `a=ice-pwd:${parsed.p}`,
    'a=ice-options:trickle',
    `a=fingerprint:sha-256 ${parsed.f}`,
    `a=setup:${parsed.s}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
    ...candLines,
    '',
  ];
  return { type, sdp: sdpLines.join('\r\n') };
}

export interface TransferHeader {
  kind: 'meta';
  fileName: string;
  totalBytes: number;
  totalChunks: number;
  sha256: string;
}

export function chunkBytesForTransfer(bytes: Uint8Array, chunkSize = 16384): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let off = 0; off < bytes.length; off += chunkSize) {
    chunks.push(bytes.slice(off, off + chunkSize));
  }
  return chunks;
}

export class ChunkReassembler {
  private header: TransferHeader | null = null;
  private chunks: Uint8Array[] = [];
  private receivedBytes = 0;

  setHeader(header: TransferHeader) {
    this.header = header;
    this.chunks = [];
    this.receivedBytes = 0;
  }

  pushChunk(chunk: Uint8Array): { receivedBytes: number; totalBytes: number; progressPercent: number } {
    if (!this.header) throw new Error('Получен блок данных до заголовка передачи.');
    this.chunks.push(chunk);
    this.receivedBytes += chunk.length;
    const progressPercent = this.header.totalBytes > 0
      ? Math.min(100, Math.round((this.receivedBytes / this.header.totalBytes) * 100))
      : 100;
    return { receivedBytes: this.receivedBytes, totalBytes: this.header.totalBytes, progressPercent };
  }

  isComplete(): boolean {
    return this.header !== null && this.receivedBytes >= this.header.totalBytes;
  }

  async finalize(): Promise<{ fileName: string; blob: Blob }> {
    if (!this.header) throw new Error('Передача не начата.');
    const merged = new Uint8Array(this.receivedBytes);
    let offset = 0;
    for (const ch of this.chunks) {
      merged.set(ch, offset);
      offset += ch.length;
    }
    const actualHash = await sha256Hex(merged);
    if (actualHash !== this.header.sha256) {
      throw new Error('Контрольная сумма SHA-256 пакета не совпала при P2P-передаче.');
    }
    return {
      fileName: this.header.fileName,
      blob: new Blob([merged], { type: 'application/zip' }),
    };
  }
}

async function waitIceComplete(pc: RTCPeerConnection, timeoutMs = 2500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise<void>(resolve => {
    const timer = window.setTimeout(resolve, timeoutMs);
    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

export interface P2pSenderSession {
  offerToken: string;
  applyAnswer: (answerToken: string) => Promise<void>;
  sendFileBlob: (fileName: string, blob: Blob, onProgress?: (pct: number) => void) => Promise<void>;
  close: () => void;
}

/** Создаёт локальную P2P-сессию отправителя (без интернета, по локальному Wi-Fi / hotspot). */
export async function openP2pSenderSession(onChannelOpen: () => void, onStatus: (msg: string) => void): Promise<P2pSenderSession> {
  if (typeof RTCPeerConnection === 'undefined') {
    throw new Error('Браузер не поддерживает WebRTC.');
  }
  const pc = new RTCPeerConnection({ iceServers: [] });
  const channel = pc.createDataChannel('eop-project-sync', { ordered: true });
  channel.binaryType = 'arraybuffer';

  let openPromiseResolve: (() => void) | null = null;
  const openPromise = new Promise<void>(resolve => { openPromiseResolve = resolve; });
  channel.onopen = () => {
    onStatus('Соединение WebRTC установлено — можно передавать проект!');
    openPromiseResolve?.();
    onChannelOpen();
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
      onStatus('P2P-соединение разорвано.');
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitIceComplete(pc);
  const offerToken = encodeCompactSignal('offer', pc.localDescription?.sdp ?? offer.sdp ?? '');

  return {
    offerToken,
    applyAnswer: async (answerToken: string) => {
      const remoteDesc = decodeCompactSignal(answerToken);
      await pc.setRemoteDescription(remoteDesc);
    },
    sendFileBlob: async (fileName: string, blob: Blob, onProgress?: (pct: number) => void) => {
      await openPromise;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const chunks = chunkBytesForTransfer(bytes, 16384);
      const header: TransferHeader = {
        kind: 'meta',
        fileName,
        totalBytes: bytes.length,
        totalChunks: chunks.length,
        sha256: await sha256Hex(bytes),
      };
      channel.send(JSON.stringify(header));
      for (let i = 0; i < chunks.length; i += 1) {
        while (channel.bufferedAmount > 262144) {
          await new Promise(r => window.setTimeout(r, 15));
        }
        channel.send(chunks[i].slice().buffer);
        onProgress?.(Math.round(((i + 1) / chunks.length) * 100));
      }
      onStatus(`Пакет ${fileName} успешно передан!`);
    },
    close: () => {
      channel.close();
      pc.close();
    },
  };
}

/** Принимает Offer-код от отправителя, формирует Answer-код и ждёт поступления ZIP-пакета. */
export async function openP2pReceiverSession(
  offerToken: string,
  onProgress: (pct: number) => void,
  onFileReceived: (res: { fileName: string; blob: Blob }) => Promise<void> | void,
  onStatus: (msg: string) => void,
): Promise<{ answerToken: string; close: () => void }> {
  if (typeof RTCPeerConnection === 'undefined') {
    throw new Error('Браузер не поддерживает WebRTC.');
  }
  const pc = new RTCPeerConnection({ iceServers: [] });
  const reassembler = new ChunkReassembler();

  pc.ondatachannel = ev => {
    const ch = ev.channel;
    ch.binaryType = 'arraybuffer';
    ch.onopen = () => onStatus('Канал приёма открыт — ожидание пакета проекта…');
    ch.onmessage = async msgEvent => {
      if (typeof msgEvent.data === 'string') {
        const hdr = JSON.parse(msgEvent.data) as TransferHeader;
        reassembler.setHeader(hdr);
        onStatus(`Приём ${hdr.fileName} (${Math.round(hdr.totalBytes / 1024)} КБ)…`);
      } else {
        const chunk = new Uint8Array(msgEvent.data as ArrayBuffer);
        const st = reassembler.pushChunk(chunk);
        onProgress(st.progressPercent);
        if (reassembler.isComplete()) {
          const finalFile = await reassembler.finalize();
          onStatus(`Получен ${finalFile.fileName} (SHA-256 проверен). Выполняется слияние…`);
          await onFileReceived(finalFile);
        }
      }
    };
  };

  await pc.setRemoteDescription(decodeCompactSignal(offerToken));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await waitIceComplete(pc);
  const answerToken = encodeCompactSignal('answer', pc.localDescription?.sdp ?? answer.sdp ?? '');

  return {
    answerToken,
    close: () => pc.close(),
  };
}
