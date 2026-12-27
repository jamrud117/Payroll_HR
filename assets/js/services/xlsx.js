// Menulis dan membaca berkas Excel (.xlsx) tanpa pustaka tambahan.
// Berkas .xlsx adalah arsip ZIP berisi beberapa file XML.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// ZIP -----------------------------------------------------------------------------------------------------

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

async function zip(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const path = encoder.encode(name);
    const raw = encoder.encode(text);
    const body = await pipe(raw, new CompressionStream('deflate-raw'));
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(8, 8, true);
    head.setUint16(12, 0x5a21, true); // 1 Jan 2025
    head.setUint32(14, crc32(raw), true);
    head.setUint32(18, body.length, true);
    head.setUint32(22, raw.length, true);
    head.setUint16(26, path.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer).set(new Uint8Array(head.buffer, 4, 26), 6);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), path);
    chunks.push(new Uint8Array(head.buffer), path, body);
    offset += 30 + path.length + body.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, central.length / 2, true);
  end.setUint16(10, central.length / 2, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

async function unzip(buffer) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('File ini bukan Excel .xlsx yang utuh.');
  const files = {};
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = decoder.decode(new Uint8Array(buffer, at + 46, nameLength));
    const local = view.getUint32(at + 42, true);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files[name] = async () => {
      const body = new Uint8Array(buffer, start, size);
      return decoder.decode(method === 8 ? await pipe(body, new DecompressionStream('deflate-raw')) : body);
    };
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

// Menulis ----------------------------------------------------------------------------------------------------

const xml = (value) => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function columnName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

const DAY = 86400000;
const EPOCH = Date.UTC(1899, 11, 30);
const serial = (date) => (Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) - EPOCH) / DAY;
export const fromSerial = (n) => new Date(EPOCH + Math.round(n) * DAY).toISOString().slice(0, 10);

// Urutan gaya sel; nomornya dipakai di atribut s
const STYLES = ['default', 'title', 'note', 'header', 'text', 'number', 'decimal', 'date', 'center', 'totalText', 'total', 'hadir', 'telat', 'izin', 'sakit', 'cuti', 'dinas', 'alfa', 'off'];
const S = Object.fromEntries(STYLES.map((name, i) => [name, i]));
const FILLS = ['16242C', 'FDECD8', 'E3EDF9', 'FBE6EF', 'ECE8F9', 'DCF0F1', 'C9303C', 'EEF1F2'];
const styleSheet = () => {
  const font = (extra, color = '16242C', size = 10) => `<font>${extra}<sz val="${size}"/><color rgb="FF${color}"/><name val="Arial"/></font>`;
  const xf = ({ num = 0, f = 0, fill = 0, border = 1, align = '' }) => `<xf numFmtId="${num}" fontId="${f}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align && `<alignment ${align}/>`}</xf>`;
  const mid = 'vertical="center"';
  const center = `horizontal="center" ${mid}`;
  const cells = [
    { border: 0 }, { f: 2, border: 0 }, { f: 3, border: 0 }, { f: 4, fill: 2, align: `${center} wrapText="1"` }, { align: mid }, { num: 3, align: mid }, { num: 4, align: mid }, { num: 164, align: center }, { align: center },
    { f: 1, border: 2, align: mid }, { f: 1, num: 3, border: 2, align: mid }, { align: center }, ...[3, 4, 5, 6, 7].map((fill) => ({ fill, align: center })), { f: 4, fill: 8, align: center }, { fill: 9, align: center },
  ];
  const side = (tag, style, color) => `<${tag} style="${style}"><color rgb="FF${color}"/></${tag}>`;
  const thin = (color) => ['left', 'right', 'top', 'bottom'].map((t) => side(t, 'thin', color)).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="5">${font('')}${font('<b/>')}${font('<b/>', '16242C', 14)}${font('', '5F6F78')}${font('<b/>', 'FFFFFF')}</fonts>
<fills count="${FILLS.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${FILLS.map((c) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`).join('')}</fills>
<borders count="3"><border/><border>${thin('DCE2E5')}</border><border>${side('left', 'thin', 'DCE2E5')}${side('right', 'thin', 'DCE2E5')}${side('top', 'medium', '16242C')}${side('bottom', 'thin', 'DCE2E5')}</border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${cells.length}">${cells.map(xf).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
};

const TYPE_STYLE = { money: 'number', number: 'number', decimal: 'decimal', date: 'date', center: 'center' };

function cellXml(ref, value, style) {
  if (value == null || value === '') return `<c r="${ref}" s="${S[style]}"/>`;
  if (style === 'date') return /^\d{4}-\d\d-\d\d/.test(value) ? `<c r="${ref}" s="${S.date}"><v>${serial(value)}</v></c>` : `<c r="${ref}" s="${S.center}"/>`;
  if (typeof value === 'number') return `<c r="${ref}" s="${S[style]}"><v>${value}</v></c>`;
  return `<c r="${ref}" s="${S[style]}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
}

function sheetXml({ title, note, columns, rows, totals, freeze = 1 }) {
  const lines = [];
  const add = (cells, height) => lines.push(`<row r="${lines.length + 1}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells}</row>`);
  if (title) add(cellXml('A1', title, 'title'), 22);
  if (note) add(cellXml(`A${lines.length + 1}`, note, 'note'));
  if (title || note) add('');
  const head = lines.length + 1;
  add(columns.map((c, i) => cellXml(`${columnName(i)}${head}`, c.header, 'header')).join(''), 30);
  for (const row of rows) {
    const r = lines.length + 1;
    add(row.map((value, i) => {
      // Sel boleh membawa warnanya sendiri: { value, tone }
      const tinted = value !== null && typeof value === 'object';
      return cellXml(`${columnName(i)}${r}`, tinted ? value.value : value, tinted ? value.tone : TYPE_STYLE[columns[i].type] ?? 'text');
    }).join(''));
  }
  if (totals && rows.length) {
    const r = lines.length + 1;
    add(columns.map((c, i) => {
      const ref = `${columnName(i)}${r}`;
      if (c.type !== 'money' && !c.total) return cellXml(ref, i === 0 ? 'Total' : '', 'totalText');
      return `<c r="${ref}" s="${S.total}"><f>SUM(${columnName(i)}${head + 1}:${columnName(i)}${r - 1})</f><v>${rows.reduce((t, row) => t + (Number(row[i]) || 0), 0)}</v></c>`;
    }).join(''));
  }
  const last = `${columnName(columns.length - 1)}${head + rows.length}`;
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane xSplit="${freeze}" ySplit="${head}" topLeftCell="${columnName(freeze)}${head + 1}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 16}" customWidth="1"/>`).join('')}</cols><sheetData>${lines.join('')}</sheetData><autoFilter ref="A${head}:${last}"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`;
}

const sheetName = (name) => xml(name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));

/** sheets: [{ name, title, note, columns: [{ header, width, type }], rows, totals }] */
async function buildXlsx(sheets) {
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${sheetName(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': styleSheet(),
  };
  sheets.forEach((sheet, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(sheet); });
  return zip(files);
}

export async function downloadXlsx(filename, sheets) {
  const url = URL.createObjectURL(await buildXlsx(sheets));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Membaca ------------------------------------------------------------------------------------------------------------

/** Baca lembar pertama menjadi larik baris. Angka tetap angka, teks tetap teks. */
export async function readXlsx(file) {
  const files = await unzip(await file.arrayBuffer());
  const parse = async (name) => files[name] && new DOMParser().parseFromString(await files[name](), 'application/xml');
  const all = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
  const shared = await parse('xl/sharedStrings.xml');
  const strings = shared ? all(shared, 'si').map((si) => all(si, 't').map((t) => t.textContent).join('')) : [];
  const workbook = await parse('xl/workbook.xml');
  const rels = await parse('xl/_rels/workbook.xml.rels');
  const id = all(workbook, 'sheet')[0].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const target = all(rels, 'Relationship').find((r) => r.getAttribute('Id') === id).getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/');
  const sheet = await parse(target);
  return all(sheet, 'row').map((row) => {
    const cells = [];
    for (const c of all(row, 'c')) {
      const letters = c.getAttribute('r').replace(/\d/g, '');
      const index = [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const type = c.getAttribute('t');
      const v = all(c, 'v')[0]?.textContent;
      if (type === 'inlineStr') cells[index] = all(c, 't').map((t) => t.textContent).join('');
      else if (type === 's') cells[index] = strings[+v];
      else if (type === 'str' || type === 'b') cells[index] = v;
      else if (v != null) cells[index] = Number(v);
    }
    return cells;
  });
}

export async function readCsv(file) {
  const text = (await file.text()).replace(/^\ufeff/, '');
  const comma = (text.split('\n')[0].match(/;/g) ?? []).length > (text.split('\n')[0].match(/,/g) ?? []).length ? ';' : ',';
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === comma || ch === '\n') {
      rows.at(-1).push(cell.replace(/\r$/, ''));
      cell = '';
      if (ch === '\n') rows.push([]);
    } else cell += ch;
  }
  rows.at(-1).push(cell);
  return rows;
}
