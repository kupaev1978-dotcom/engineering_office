export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Для контрольной суммы вложения требуется безопасный контекст HTTPS.');
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes.slice().buffer);
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('');
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Сжимает изображение площадки или плана перед сохранением в IndexedDB (по умолчанию до 1400 px по большей стороне). */
export async function compressSiteImage(file: File, maxDim = 1400): Promise<{ bytes: Uint8Array; mimeType: string; fileName: string }> {
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml' || typeof document === 'undefined') {
    return { bytes: rawBytes, mimeType: file.type || 'application/octet-stream', fileName: file.name };
  }
  return (await encodeImageBytes(rawBytes, file.name, file.type, maxDim, 0.78)) ?? {
    bytes: rawBytes,
    mimeType: file.type || 'application/octet-stream',
    fileName: file.name,
  };
}

/** Дополнительно сжимает уже сохранённое фото в base64; null — если сжать меньше не удалось. */
export async function recompressImageBase64(
  dataBase64: string,
  fileName: string,
  options?: { maxDim?: number; quality?: number },
): Promise<{ bytes: Uint8Array; mimeType: string; fileName: string } | null> {
  if (!dataBase64 || typeof document === 'undefined') return null;
  let rawBytes: Uint8Array;
  try {
    rawBytes = base64ToBytes(dataBase64);
  } catch {
    return null;
  }
  if (rawBytes.length === 0) return null;
  const packed = await encodeImageBytes(rawBytes, fileName, 'image/jpeg', options?.maxDim ?? 1200, options?.quality ?? 0.72);
  if (!packed || packed.bytes.length >= rawBytes.length) return null;
  return packed;
}

async function encodeImageBytes(
  rawBytes: Uint8Array,
  fileName: string,
  mimeType: string,
  maxDim: number,
  quality: number,
): Promise<{ bytes: Uint8Array; mimeType: string; fileName: string } | null> {
  if (typeof document === 'undefined') return null;
  const sourceBlob = new Blob([rawBytes], { type: mimeType || 'image/jpeg' });
  const bitmapUrl = URL.createObjectURL(sourceBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось декодировать изображение.'));
      el.src = bitmapUrl;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) return null;
    const compressed = new Uint8Array(await blob.arrayBuffer());
    if (compressed.length >= rawBytes.length) return null;
    const cleanName = (fileName || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
    return { bytes: compressed, mimeType: 'image/jpeg', fileName: cleanName };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
