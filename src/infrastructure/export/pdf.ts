/**
 * Генератор архивных PDF-документов (PDF 1.4, встроенный TrueType-шрифт,
 * XMP-метаданные с признаком PDF/A-1b, без шифрования и прозрачности).
 * Используется для выгрузки исполнительной документации в открытом формате PDF/A
 * без внешних зависимостей: шрифт LiberationSans берётся из public/fonts.
 */

export type PdfBlock =
  | { kind: 'title'; text: string; subtitle?: string }
  | { kind: 'heading'; text: string; level?: 1 | 2 }
  | { kind: 'paragraph'; text: string; small?: boolean; bold?: boolean }
  | { kind: 'field'; label: string; value: string }
  | { kind: 'table'; headers: string[]; rows: Array<Array<string | number>>; colWidthsPct?: number[] }
  | { kind: 'signatures'; items: Array<{ role: string; signer: string; basis?: string }> }
  | { kind: 'pagebreak' };

interface PdfObjectPart {
  parts: Array<string | Uint8Array>;
}

interface TrueType {
  unitsPerEm: number;
  glyphForCodePoint: (cp: number) => number;
  advanceForGlyph: (gid: number) => number;
}

function parseTrueType(fontBytes: Uint8Array): TrueType {
  const view = new DataView(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength);
  const numTables = view.getUint16(4);
  const tables = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i < numTables; i += 1) {
    const pos = 12 + i * 16;
    const tag = String.fromCharCode(fontBytes[pos], fontBytes[pos + 1], fontBytes[pos + 2], fontBytes[pos + 3]);
    tables.set(tag, { offset: view.getUint32(pos + 8), length: view.getUint32(pos + 12) });
  }
  const head = tables.get('head');
  const hhea = tables.get('hhea');
  const hmtx = tables.get('hmtx');
  const cmap = tables.get('cmap');
  if (!head || !hhea || !hmtx || !cmap) throw new Error('Шрифт PDF/A не содержит обязательных таблиц TrueType.');

  const unitsPerEm = view.getUint16(head.offset + 18) || 1000;
  const numberOfHMetrics = view.getUint16(hhea.offset + 34);
  const advanceForGlyph = (gid: number): number => {
    if (numberOfHMetrics <= 0) return unitsPerEm;
    const index = Math.min(gid, numberOfHMetrics - 1);
    return view.getUint16(hmtx.offset + index * 4) || unitsPerEm;
  };

  // Ищем Unicode BMP подтаблицу формата 4 (Windows Unicode или Unicode platform).
  const subtableCount = view.getUint16(cmap.offset + 2);
  let format4Offset = -1;
  let preferredOffset = -1;
  for (let i = 0; i < subtableCount; i += 1) {
    const record = cmap.offset + 4 + i * 8;
    const platformId = view.getUint16(record);
    const encodingId = view.getUint16(record + 2);
    const subOffset = cmap.offset + view.getUint32(record + 4);
    if (view.getUint16(subOffset) !== 4) continue;
    if (format4Offset < 0) format4Offset = subOffset;
    if (platformId === 3 && encodingId === 1) { preferredOffset = subOffset; break; }
    if (platformId === 0 && preferredOffset < 0) preferredOffset = subOffset;
  }
  const sub = preferredOffset >= 0 ? preferredOffset : format4Offset;
  if (sub < 0) {
    return { unitsPerEm, glyphForCodePoint: () => 0, advanceForGlyph };
  }
  const segCount = view.getUint16(sub + 6) / 2;
  const endCodes = sub + 14;
  const startCodes = endCodes + segCount * 2 + 2;
  const idDeltas = startCodes + segCount * 2;
  const idRangeOffsets = idDeltas + segCount * 2;

  const glyphForCodePoint = (cp: number): number => {
    if (cp < 0 || cp > 0xFFFF) return 0;
    for (let i = 0; i < segCount; i += 1) {
      const endCode = view.getUint16(endCodes + i * 2);
      if (cp > endCode) continue;
      const startCode = view.getUint16(startCodes + i * 2);
      if (cp < startCode) return 0;
      const idDelta = view.getInt16(idDeltas + i * 2);
      const idRangeOffset = view.getUint16(idRangeOffsets + i * 2);
      if (idRangeOffset === 0) return (cp + idDelta) & 0xFFFF;
      const glyphAddress = idRangeOffsets + i * 2 + idRangeOffset + (cp - startCode) * 2;
      if (glyphAddress + 1 >= fontBytes.length) return 0;
      const gid = view.getUint16(glyphAddress);
      return gid === 0 ? 0 : (gid + idDelta) & 0xFFFF;
    }
    return 0;
  };

  return { unitsPerEm, glyphForCodePoint, advanceForGlyph };
}

function latin1(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 0xFF;
  return out;
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function xmlEsc(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function pdfHexText(text: string): string {
  const bytes = utf8(text);
  let out = '<FEFF';
  for (const b of bytes) out += b.toString(16).padStart(2, '0').toUpperCase();
  return `${out}>`;
}

function pdfDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 42;
const MARGIN_TOP = 46;
const MARGIN_BOTTOM = 46;
const LINE_HEIGHT = 13.2;

interface GlyphRun {
  hex: string;
  width: number;
}

/** Строит PDF-документ (PDF 1.4 + XMP PDF/A-1b + встроенный TrueType-шрифт). */
export function buildPdfA(args: {
  title: string;
  subtitle?: string;
  blocks: readonly PdfBlock[];
  fontBytes: Uint8Array;
}): Uint8Array {
  const font = parseTrueType(args.fontBytes);
  const contentWidth = PAGE_WIDTH - MARGIN_X * 2;
  const generatedAt = new Date();

  const pages: string[][] = [[]];
  let pageIndex = 0;
  let y = PAGE_HEIGHT - MARGIN_TOP;
  const usedGlyphs = new Map<number, number>();

  const encodeText = (text: string, size: number): GlyphRun => {
    const clean = String(text ?? '').replace(/\t/g, ' ').replace(/[\r\n]+/g, ' ');
    let hex = '';
    let width = 0;
    for (const ch of clean) {
      const cp = ch.codePointAt(0) ?? 0x20;
      let gid = font.glyphForCodePoint(cp);
      if (gid === 0 && cp !== 0x20) {
        // Символы вне шрифта заменяем на понятный знак, чтобы не рисовать «квадрат».
        gid = font.glyphForCodePoint(0x3F) || 0;
      }
      usedGlyphs.set(gid, cp);
      hex += gid.toString(16).padStart(4, '0').toUpperCase();
      width += (font.advanceForGlyph(gid) / font.unitsPerEm) * size;
    }
    return { hex, width };
  };

  const measure = (text: string, size: number): number => encodeText(text, size).width;
  const newPage = () => {
    pageIndex += 1;
    pages.push([]);
    y = PAGE_HEIGHT - MARGIN_TOP;
  };
  const ensure = (height: number) => {
    if (y - height < MARGIN_BOTTOM) newPage();
  };
  const drawText = (text: string, x: number, baselineY: number, size: number) => {
    const run = encodeText(text, size);
    if (!run.hex) return;
    pages[pageIndex].push(`BT /F1 ${size.toFixed(2)} Tf 1 0 0 1 ${x.toFixed(2)} ${baselineY.toFixed(2)} Tm <${run.hex}> Tj ET`);
  };
  const drawRule = (x1: number, y1: number, x2: number, y2: number, width = 0.6) => {
    pages[pageIndex].push(`${width.toFixed(2)} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  };
  const drawRect = (x: number, rectY: number, w: number, h: number, fillGray?: number) => {
    if (fillGray !== undefined) {
      pages[pageIndex].push(`${fillGray.toFixed(2)} g ${x.toFixed(2)} ${rectY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f 0 g`);
    }
    pages[pageIndex].push(`0.6 w ${x.toFixed(2)} ${rectY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
  };
  const wrapText = (text: string, size: number, maxWidth: number): string[] => {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const words = clean.split(' ');
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      current = '';
      if (measure(word, size) <= maxWidth) {
        current = word;
        continue;
      }
      let chunk = '';
      for (const ch of word) {
        const next = chunk + ch;
        if (measure(next, size) > maxWidth && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk = next;
        }
      }
      current = chunk;
    }
    if (current) lines.push(current);
    return lines;
  };

  // Шапка документа
  const drawTitle = (text: string, subtitle?: string) => {
    const titleSize = 15;
    const lines = wrapText(text, titleSize, contentWidth);
    for (const line of lines) {
      ensure(20);
      const w = measure(line, titleSize);
      y -= 18;
      drawText(line, MARGIN_X + Math.max(0, (contentWidth - w) / 2), y, titleSize);
    }
    if (subtitle) {
      const subSize = 9.5;
      for (const line of wrapText(subtitle, subSize, contentWidth)) {
        ensure(14);
        const w = measure(line, subSize);
        y -= 12;
        drawText(line, MARGIN_X + Math.max(0, (contentWidth - w) / 2), y, subSize);
      }
    }
    y -= 10;
  };

  drawTitle(args.title, args.subtitle);

  for (const block of args.blocks) {
    if (block.kind === 'pagebreak') { newPage(); continue; }
    if (block.kind === 'title') { drawTitle(block.text, block.subtitle); continue; }
    if (block.kind === 'heading') {
      const size = block.level === 2 ? 11 : 12.5;
      ensure(26);
      y -= 16;
      drawText(block.text, MARGIN_X, y, size);
      y -= 4;
      drawRule(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y, 0.7);
      y -= 10;
      continue;
    }
    if (block.kind === 'paragraph') {
      const size = block.small ? 8.8 : 10;
      for (const part of String(block.text ?? '').split(/\r?\n/)) {
        for (const line of wrapText(part, size, contentWidth)) {
          ensure(LINE_HEIGHT);
          y -= LINE_HEIGHT;
          drawText(line, MARGIN_X, y, size);
        }
      }
      y -= 3;
      continue;
    }
    if (block.kind === 'field') {
      const size = 9.6;
      for (const line of wrapText(block.label, size, contentWidth)) {
        ensure(LINE_HEIGHT);
        y -= LINE_HEIGHT;
        drawText(line, MARGIN_X, y, size);
      }
      for (const line of wrapText(block.value || '—', size + 0.4, contentWidth - 10)) {
        ensure(LINE_HEIGHT + 2);
        y -= LINE_HEIGHT + 1;
        drawText(line, MARGIN_X + 10, y, size + 0.4);
      }
      y -= 4;
      continue;
    }
    if (block.kind === 'signatures') {
      ensure(40);
      y -= 12;
      for (const item of block.items) {
        const lines = [
          item.role,
          item.signer || '________________',
          ...(item.basis ? [item.basis] : []),
        ];
        for (const text of lines) {
          for (const line of wrapText(text, 9.2, contentWidth)) {
            ensure(LINE_HEIGHT);
            y -= LINE_HEIGHT;
            drawText(line, MARGIN_X, y, 9.2);
          }
        }
        y -= 6;
        drawRule(MARGIN_X, y, MARGIN_X + 220, y, 0.5);
        y -= 12;
      }
      continue;
    }
    if (block.kind === 'table') {
      const colCount = Math.max(1, block.headers.length);
      const totalPct = block.colWidthsPct && block.colWidthsPct.length === colCount
        ? block.colWidthsPct.reduce((sum, value) => sum + value, 0) || 100
        : 100;
      const widths = block.colWidthsPct && block.colWidthsPct.length === colCount
        ? block.colWidthsPct.map(value => (value / totalPct) * contentWidth)
        : Array.from({ length: colCount }, () => contentWidth / colCount);
      const cellSize = 8.4;
      const pad = 3;
      const drawRow = (cells: Array<string | number>, header: boolean) => {
        const wrapped = cells.map((cell, idx) => wrapText(String(cell ?? ''), cellSize, widths[idx] - pad * 2));
        const lineCount = Math.max(1, ...wrapped.map(lines => lines.length));
        const rowHeight = lineCount * 10.6 + pad * 2;
        ensure(rowHeight + 2);
        const rowTop = y;
        let x = MARGIN_X;
        for (let c = 0; c < colCount; c += 1) {
          drawRect(x, rowTop - rowHeight, widths[c], rowHeight, header ? 0.9 : undefined);
          let textY = rowTop - pad - 8;
          for (const line of wrapped[c] ?? []) {
            drawText(line, x + pad, textY, cellSize);
            textY -= 10.6;
          }
          x += widths[c];
        }
        y = rowTop - rowHeight;
      };
      y -= 4;
      drawRow(block.headers, true);
      for (const row of block.rows) drawRow(row, false);
      y -= 8;
    }
  }

  // Номера страниц
  const totalPages = pages.length;
  for (let p = 0; p < pages.length; p += 1) {
    pages[p].push(`BT /F1 8 Tf 1 0 0 1 ${(PAGE_WIDTH / 2 - 20).toFixed(2)} ${(MARGIN_BOTTOM / 2 + 6).toFixed(2)} Tm <${encodeText(`Стр. ${p + 1} из ${totalPages}`, 8).hex}> Tj ET`);
  }

  // Ресурсы шрифта: ширина глифов и ToUnicode
  const widthEntries: string[] = [];
  const unicodeEntries: string[] = [];
  for (const [gid, cp] of usedGlyphs) {
    const width = Math.round((font.advanceForGlyph(gid) / font.unitsPerEm) * 1000);
    widthEntries.push(`${gid} [${width}]`);
    const utf16 = String.fromCharCode(cp).split('').map(ch => ch.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()).join('');
    unicodeEntries.push(`<${gid.toString(16).padStart(4, '0').toUpperCase()}> <${utf16 || '0020'}>`);
  }
  const toUnicodeChunks: string[] = [];
  for (let i = 0; i < unicodeEntries.length; i += 100) {
    const chunk = unicodeEntries.slice(i, i + 100);
    toUnicodeChunks.push(`${chunk.length} beginbfchar\n${chunk.join('\n')}\nendbfchar`);
  }
  const toUnicode = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
    ...toUnicodeChunks,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n');

  const now = pdfDate(generatedAt);
  const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <pdfaid:part>1</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(args.title)}</rdf:li></rdf:Alt></dc:title>
   <dc:creator><rdf:Seq><rdf:li>Инженерный офис PRO</rdf:li></rdf:Seq></dc:creator>
   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(args.subtitle ?? args.title)}</rdf:li></rdf:Alt></dc:description>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
   <xmp:CreateDate>${generatedAt.toISOString()}</xmp:CreateDate>
   <xmp:ModifyDate>${generatedAt.toISOString()}</xmp:ModifyDate>
   <xmp:CreatorTool>Инженерный офис PRO</xmp:CreatorTool>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

  // Объекты PDF
  const objects: PdfObjectPart[] = [];
  const addObject = (parts: Array<string | Uint8Array>): number => {
    objects.push({ parts });
    return objects.length;
  };
  const catalogId = addObject([]);
  const pagesId = addObject([]);
  const fontId = addObject([]);
  const cidFontId = addObject([]);
  const descriptorId = addObject([]);
  const metadataId = addObject([]);
  const toUnicodeId = addObject([]);
  const fontFileId = addObject([]);
  const infoId = addObject([]);

  const contentIds: number[] = [];
  const pageIds: number[] = [];
  for (const commands of pages) {
    const streamText = commands.join('\n');
    const contentId = addObject([`<< /Length ${streamText.length} >>\nstream\n${streamText}\nendstream`]);
    contentIds.push(contentId);
    pageIds.push(addObject([]));
  }

  objects[catalogId - 1].parts = [`<< /Type /Catalog /Pages ${pagesId} 0 R /Metadata ${metadataId} 0 R /Lang (ru-RU) >>`];
  objects[pagesId - 1].parts = [`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`];
  pageIds.forEach((pageId, index) => {
    objects[pageId - 1].parts = [
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH.toFixed(2)} ${PAGE_HEIGHT.toFixed(2)}] /Resources << /Font << /F1 ${fontId} 0 R >> /ProcSet [/PDF /Text] >> /Contents ${contentIds[index]} 0 R >>`,
    ];
  });
  objects[fontId - 1].parts = [
    `<< /Type /Font /Subtype /Type0 /BaseFont /LiberationSans /Encoding /Identity-H /DescendantFonts [${cidFontId} 0 R] /ToUnicode ${toUnicodeId} 0 R >>`,
  ];
  objects[cidFontId - 1].parts = [
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /LiberationSans /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptorId} 0 R /DW 1000 /W [${widthEntries.join(' ')}] /CIDToGIDMap /Identity >>`,
  ];
  objects[descriptorId - 1].parts = [
    `<< /Type /FontDescriptor /FontName /LiberationSans /Flags 32 /FontBBox [-543 -303 1300 1036] /ItalicAngle 0 /Ascent 905 /Descent -212 /CapHeight 716 /StemV 80 /FontFile2 ${fontFileId} 0 R >>`,
  ];
  objects[metadataId - 1].parts = [
    `<< /Type /Metadata /Subtype /XML /Length ${utf8(xmp).length} >>\nstream\n`,
    utf8(xmp),
    '\nendstream',
  ];
  const toUnicodeBytes = latin1(toUnicode);
  objects[toUnicodeId - 1].parts = [
    `<< /Length ${toUnicodeBytes.length} >>\nstream\n`,
    toUnicodeBytes,
    '\nendstream',
  ];
  objects[fontFileId - 1].parts = [
    `<< /Length ${args.fontBytes.length} /Length1 ${args.fontBytes.length} >>\nstream\n`,
    args.fontBytes,
    '\nendstream',
  ];
  objects[infoId - 1].parts = [
    `<< /Title ${pdfHexText(args.title)} /Author ${pdfHexText('Инженерный офис PRO')} /Subject ${pdfHexText(args.subtitle ?? args.title)} /Creator ${pdfHexText('Инженерный офис PRO')} /Producer ${pdfHexText('Инженерный офис PRO · PDF/A export')} /CreationDate (${now}) /ModDate (${now}) >>`,
  ];

  // Сборка файла с таблицей xref
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? latin1(part) : part;
    chunks.push(bytes);
    offset += bytes.length;
  };
  push('%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n');
  const xrefOffsets: number[] = [0];
  objects.forEach((obj, index) => {
    xrefOffsets.push(offset);
    push(`${index + 1} 0 obj\n`);
    for (const part of obj.parts) push(part);
    push('\nendobj\n');
  });
  const xrefStart = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(xrefOffsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  push(xref);
  push(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R /ID [<${pdfHexText(args.title).slice(1, -1).slice(0, 32).padEnd(32, '0')}> <${pdfHexText(args.title).slice(1, -1).slice(0, 32).padEnd(32, '0')}>] >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  return output;
}

let cachedFontBytes: Uint8Array | null = null;

/** Загружает шрифт LiberationSans из public/fonts (кэшируется на время сессии). */
export async function loadPdfFontBytes(): Promise<Uint8Array> {
  if (cachedFontBytes) return cachedFontBytes;
  if (typeof document === 'undefined' || typeof fetch !== 'function') {
    throw new Error('Шрифт для PDF/A доступен только в браузере.');
  }
  const url = new URL('fonts/LiberationSans-Regular.ttf', document.baseURI).toString();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Не удалось загрузить шрифт для PDF/A (${response.status}).`);
  cachedFontBytes = new Uint8Array(await response.arrayBuffer());
  return cachedFontBytes;
}
