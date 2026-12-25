/** Общие форматтеры и утилиты экранов раздела «Документы и ПТО». */

export const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

export const uid = () => crypto.randomUUID();

export const stamp = () => new Date().toISOString();

export const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));

export const escHtml = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
