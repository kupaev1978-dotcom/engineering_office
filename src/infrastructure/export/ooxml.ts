import { createZip, utf8, type ZipEntry } from '../backup/zip';

export type DocxBlock =
  | { kind: 'title'; text: string; subtitle?: string }
  | { kind: 'heading'; text: string; level?: 1 | 2 }
  | { kind: 'paragraph'; text: string; bold?: boolean; italic?: boolean; align?: 'left' | 'center' | 'right'; small?: boolean }
  | { kind: 'field'; label: string; value: string }
  | { kind: 'table'; headers: string[]; rows: Array<Array<string | number>>; colWidthsPct?: number[]; headerFill?: string }
  | { kind: 'signatures'; items: Array<{ role: string; signer: string; basis?: string }> }
  | { kind: 'image'; bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png'; caption?: string; widthMm?: number; heightMm?: number };

export interface DocxDocumentSpec {
  blocks: DocxBlock[];
  landscape?: boolean;
  fontFamily?: string;
}

export type XlsxCellStyle = 'default' | 'banner' | 'header' | 'text' | 'number' | 'pass' | 'warn';

export interface XlsxCellSpec {
  value: string | number | boolean | null;
  style?: XlsxCellStyle;
}

export interface XlsxSheetSpec {
  name: string;
  colWidths?: number[];
  rows: Array<Array<string | number | boolean | null | XlsxCellSpec>>;
  merges?: Array<{ sRow: number; sCol: number; eRow: number; eCol: number }>;
}

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function stripXmlCtrl(text: string): string {
  // Strip XML 1.0 disallowed control chars except \t, \n, \r
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

function xmlEsc(text: string): string {
  return stripXmlCtrl(text).replace(/[&<>"]/g, ch =>
    ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : '&quot;',
  );
}

function runsForText(text: string, opts: { bold?: boolean; italic?: boolean; sizeHalfPt?: number; colorHex?: string; underline?: boolean } = {}): string {
  const rPrParts: string[] = [];
  if (opts.bold) rPrParts.push('<w:b/>');
  if (opts.italic) rPrParts.push('<w:i/>');
  if (opts.underline) rPrParts.push('<w:u w:val="single"/>');
  if (opts.colorHex) rPrParts.push(`<w:color w:val="${opts.colorHex}"/>`);
  if (opts.sizeHalfPt) rPrParts.push(`<w:sz w:val="${opts.sizeHalfPt}"/><w:szCs w:val="${opts.sizeHalfPt}"/>`);
  const rPr = rPrParts.length ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';

  const parts = text.split(/\r?\n/);
  const inner = parts
    .map((line, idx) => `${idx > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEsc(line)}</w:t>`)
    .join('');
  return `<w:r>${rPr}${inner}</w:r>`;
}

/** Генерирует стандартный документ Microsoft Word (.docx) без внешних библиотек. */
export function buildDocx(spec: DocxDocumentSpec): Blob {
  const font = xmlEsc(spec.fontFamily ?? 'Times New Roman');
  const landscape = Boolean(spec.landscape);
  // A4: 210x297mm -> 11906 x 16838 dxa; margins top/right/bottom=15mm(850), left=20mm(1134)
  const pageW = landscape ? 16838 : 11906;
  const pageH = landscape ? 11906 : 16838;
  const contentWidthDxa = pageW - 1134 - 850; // 9922 portrait, 14854 landscape

  const mediaFiles: Array<{ path: string; relId: string; ext: 'jpg' | 'png'; mime: string; bytes: Uint8Array }> = [];
  let relCounter = 2; // rId1 reserved for styles.xml
  let picCounter = 1;

  const bodyXml: string[] = [];

  for (const block of spec.blocks) {
    if (block.kind === 'title') {
      bodyXml.push(
        `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="60"/></w:pPr>${runsForText(block.text, { bold: true, sizeHalfPt: 26 })}</w:p>`,
      );
      if (block.subtitle) {
        bodyXml.push(
          `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="160"/></w:pPr>${runsForText(block.subtitle, { sizeHalfPt: 20, colorHex: '444444' })}</w:p>`,
        );
      }
    } else if (block.kind === 'heading') {
      const sz = block.level === 2 ? 22 : 24;
      bodyXml.push(
        `<w:p><w:pPr><w:keepNext/><w:spacing w:before="180" w:after="80"/><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="3" w:color="94A3B8"/></w:pBdr></w:pPr>${runsForText(block.text, { bold: true, sizeHalfPt: sz })}</w:p>`,
      );
    } else if (block.kind === 'paragraph') {
      const jc = block.align ?? 'left';
      const sz = block.small ? 18 : 22;
      bodyXml.push(
        `<w:p><w:pPr><w:jc w:val="${jc}"/><w:spacing w:before="40" w:after="80"/></w:pPr>${runsForText(block.text, { bold: block.bold, italic: block.italic, sizeHalfPt: sz })}</w:p>`,
      );
    } else if (block.kind === 'field') {
      bodyXml.push(
        `<w:p><w:pPr><w:keepNext/><w:spacing w:before="80" w:after="20"/></w:pPr>${runsForText(block.label, { sizeHalfPt: 18, colorHex: '475569' })}</w:p>`,
      );
      bodyXml.push(
        `<w:p><w:pPr><w:spacing w:before="0" w:after="80"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="1E293B"/></w:pBdr></w:pPr>${runsForText(block.value.trim() || '—', { sizeHalfPt: 21 })}</w:p>`,
      );
    } else if (block.kind === 'table') {
      const colCount = Math.max(1, block.headers.length, ...block.rows.map(r => r.length));
      const pcts = block.colWidthsPct && block.colWidthsPct.length === colCount
        ? block.colWidthsPct
        : Array.from({ length: colCount }, () => 100 / colCount);
      const pctSum = pcts.reduce((s, p) => s + p, 0) || 100;
      const colWidths = pcts.map(p => Math.max(400, Math.round((contentWidthDxa * p) / pctSum)));

      const gridCols = colWidths.map(w => `<w:gridCol w:w="${w}"/>`).join('');
      const headerFill = block.headerFill ?? 'EFF4F9';

      const makeRow = (cells: Array<string | number>, isHeader: boolean) => {
        const tds = Array.from({ length: colCount }, (_, idx) => {
          const val = idx < cells.length ? String(cells[idx] ?? '') : '';
          const w = colWidths[idx];
          const shd = isHeader ? `<w:shd w:val="clear" w:color="auto" w:fill="${headerFill}"/>` : '';
          return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${shd}<w:tcMar><w:top w:w="70" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>${runsForText(val, { bold: isHeader, sizeHalfPt: 19 })}</w:p></w:tc>`;
        }).join('');
        return `<w:tr>${isHeader ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${tds}</w:tr>`;
      };

      const rowsXml = [
        ...(block.headers.length ? [makeRow(block.headers, true)] : []),
        ...block.rows.map(r => makeRow(r, false)),
      ].join('');

      bodyXml.push(
        `<w:tbl><w:tblPr><w:tblW w:w="${contentWidthDxa}" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="64748B"/><w:left w:val="single" w:sz="4" w:space="0" w:color="64748B"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="64748B"/><w:right w:val="single" w:sz="4" w:space="0" w:color="64748B"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tblBorders></w:tblPr><w:tblGrid>${gridCols}</w:tblGrid>${rowsXml}</w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="80"/></w:pPr></w:p>`,
      );
    } else if (block.kind === 'signatures') {
      const half = Math.floor(contentWidthDxa / 2);
      const rows: string[] = [];
      for (let i = 0; i < block.items.length; i += 2) {
        const pair = [block.items[i], block.items[i + 1]];
        const cells = pair.map(sig => {
          if (!sig) return `<w:tc><w:tcPr><w:tcW w:w="${half}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`;
          const basisLine = sig.basis ? `<w:p><w:pPr><w:spacing w:before="0" w:after="20"/></w:pPr>${runsForText(sig.basis, { sizeHalfPt: 17, colorHex: '475569' })}</w:p>` : '';
          return `<w:tc><w:tcPr><w:tcW w:w="${half}" w:type="dxa"/><w:tcMar><w:top w:w="100" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="100" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="20"/></w:pPr>${runsForText(sig.role, { bold: true, sizeHalfPt: 18 })}</w:p>${basisLine}<w:p><w:pPr><w:spacing w:before="160" w:after="20"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="1E293B"/></w:pBdr></w:pPr>${runsForText(sig.signer.trim() ? `                    / ${sig.signer.trim()} /` : ' (подпись, Ф.И.О.)', { sizeHalfPt: 18 })}</w:p></w:tc>`;
        }).join('');
        rows.push(`<w:tr>${cells}</w:tr>`);
      }
      bodyXml.push(
        `<w:tbl><w:tblPr><w:tblW w:w="${half * 2}" w:type="dxa"/><w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="${half}"/><w:gridCol w:w="${half}"/></w:tblGrid>${rows.join('')}</w:tbl>`,
      );
    } else if (block.kind === 'image') {
      const ext = block.mimeType === 'image/png' ? 'png' : 'jpg';
      const relId = `rId${relCounter++}`;
      const picId = picCounter++;
      const path = `word/media/image${picId}.${ext}`;
      mediaFiles.push({ path, relId, ext, mime: block.mimeType, bytes: block.bytes });
      const emuPerMm = 36000;
      const cx = Math.round((block.widthMm ?? 110) * emuPerMm);
      const cy = Math.round((block.heightMm ?? 75) * emuPerMm);
      bodyXml.push(
        `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="80" w:after="40"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${picId}" name="Photo ${picId}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${picId}" name="image${picId}.${ext}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`,
      );
      if (block.caption) {
        bodyXml.push(
          `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="100"/></w:pPr>${runsForText(block.caption, { italic: true, sizeHalfPt: 17, colorHex: '475569' })}</w:p>`,
        );
      }
    }
  }

  const orientAttr = landscape ? ' w:orient="landscape"' : '';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">
  <w:body>
    ${bodyXml.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="${pageW}" w:h="${pageH}"${orientAttr}/>
      <w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="1134" w:header="425" w:footer="425" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>
        <w:sz w:val="22"/>
        <w:szCs w:val="22"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
  </w:style>
</w:styles>`;

  const hasJpg = mediaFiles.some(m => m.ext === 'jpg');
  const hasPng = mediaFiles.some(m => m.ext === 'png');
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${hasJpg ? '<Default Extension="jpg" ContentType="image/jpeg"/>' : ''}
  ${hasPng ? '<Default Extension="png" ContentType="image/png"/>' : ''}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  ${mediaFiles.map(m => `<Relationship Id="${m.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.path.replace(/^word\//, '')}"/>`).join('\n  ')}
</Relationships>`;

  const entries: ZipEntry[] = [
    { path: '[Content_Types].xml', data: utf8.encode(contentTypesXml) },
    { path: '_rels/.rels', data: utf8.encode(rootRelsXml) },
    { path: 'word/_rels/document.xml.rels', data: utf8.encode(docRelsXml) },
    { path: 'word/styles.xml', data: utf8.encode(stylesXml) },
    { path: 'word/document.xml', data: utf8.encode(documentXml) },
    ...mediaFiles.map(m => ({ path: m.path, data: m.bytes })),
  ];

  return new Blob([createZip(entries)], { type: DOCX_MIME });
}

function colLetters(colZeroIdx: number): string {
  let n = colZeroIdx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  let base = stripXmlCtrl(raw).replace(/[\\/?*[\]:]/g, ' ').trim() || 'Лист';
  base = base.slice(0, 31).trim() || 'Лист';
  let candidate = base;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${counter++})`;
    candidate = base.slice(0, 31 - suffix.length).trim() + suffix;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

const STYLE_INDEX: Record<XlsxCellStyle, number> = {
  default: 0,
  banner: 1,
  header: 2,
  text: 3,
  number: 4,
  pass: 5,
  warn: 6,
};

/** Генерирует стандартную книгу Microsoft Excel (.xlsx) с числовыми ячейками, стилями и границами. */
export function buildXlsx(sheets: XlsxSheetSpec[]): Blob {
  const normalizedSheets = sheets.length ? sheets : [{ name: 'Данные', rows: [['Пусто']] }];
  const usedNames = new Set<string>();
  const sheetNames = normalizedSheets.map(s => sanitizeSheetName(s.name, usedNames));

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="4">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF166534"/><name val="Calibri"/></font>
  </fonts>
  <fills count="6">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE6EEF6"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEFF4F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="7">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
  </cellXfs>
</styleSheet>`;

  const worksheetEntries: ZipEntry[] = normalizedSheets.map((sheet, idx) => {
    const maxCols = Math.max(1, sheet.colWidths?.length ?? 0, ...sheet.rows.map(r => r.length));
    const colsXml = `<cols>${Array.from({ length: maxCols }, (_, c) => {
      const w = sheet.colWidths?.[c] ?? 22;
      return `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`;
    }).join('')}</cols>`;

    const rowsXml = sheet.rows
      .map((row, rIdx) => {
        const cellsXml = row
          .map((rawCell, cIdx) => {
            const ref = `${colLetters(cIdx)}${rIdx + 1}`;
            const specCell: XlsxCellSpec = rawCell !== null && typeof rawCell === 'object' && 'value' in rawCell
              ? rawCell
              : { value: rawCell as string | number | boolean | null };
            const val = specCell.value;
            if (typeof val === 'number' && Number.isFinite(val)) {
              const sIdx = STYLE_INDEX[specCell.style ?? 'number'];
              return `<c r="${ref}" s="${sIdx}" t="n"><v>${val}</v></c>`;
            }
            const str = val === null || val === undefined ? '' : typeof val === 'boolean' ? (val ? 'Да' : 'Нет') : String(val);
            const sIdx = STYLE_INDEX[specCell.style ?? 'text'];
            return `<c r="${ref}" s="${sIdx}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(str)}</t></is></c>`;
          })
          .join('');
        return `<row r="${rIdx + 1}">${cellsXml}</row>`;
      })
      .join('\n    ');

    const mergeXml = sheet.merges && sheet.merges.length
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map(m => `<mergeCell ref="${colLetters(m.sCol)}${m.sRow + 1}:${colLetters(m.eCol)}${m.eRow + 1}"/>`).join('')}</mergeCells>`
      : '';

    const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>
    ${rowsXml}
  </sheetData>
  ${mergeXml}
</worksheet>`;
    return { path: `xl/worksheets/sheet${idx + 1}.xml`, data: utf8.encode(sheetXml) };
  });

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheetNames.map((name, idx) => `<sheet name="${xmlEsc(name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`).join('\n    ')}
  </sheets>
</workbook>`;

  const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetNames.map((_, idx) => `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`).join('\n  ')}
  <Relationship Id="rId${sheetNames.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetNames.map((_, idx) => `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n  ')}
</Types>`;

  const entries: ZipEntry[] = [
    { path: '[Content_Types].xml', data: utf8.encode(contentTypesXml) },
    { path: '_rels/.rels', data: utf8.encode(rootRelsXml) },
    { path: 'xl/_rels/workbook.xml.rels', data: utf8.encode(wbRelsXml) },
    { path: 'xl/workbook.xml', data: utf8.encode(workbookXml) },
    { path: 'xl/styles.xml', data: utf8.encode(stylesXml) },
    ...worksheetEntries,
  ];

  return new Blob([createZip(entries)], { type: XLSX_MIME });
}

export function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  // На iOS Safari blob без download открывается в текущей вкладке и уводит SPA
  // в просмотрщик файла, поэтому открываем в новой вкладке и не спешим освобождать URL.
  a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Отправляет файл через системное меню Share (AirDrop / мессенджер / почта с iPhone) либо скачивает локально. */
export async function deliverExportFile(
  blob: Blob,
  fileName: string,
  preferShare: boolean,
  shareTitle?: string,
): Promise<'shared' | 'cancelled' | 'downloaded'> {
  if (preferShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
    const file = new File([blob], fileName, { type: blob.type });
    const payload = { files: [file], title: shareTitle ?? fileName };
    if (!navigator.canShare || navigator.canShare({ files: [file] })) {
      try {
        await navigator.share(payload);
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return 'cancelled';
        // Fallback to direct download if browser rejects share
      }
    }
  }
  triggerBlobDownload(blob, fileName);
  return 'downloaded';
}
