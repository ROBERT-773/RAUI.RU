export type MortgageRow = {
  id: string;
  name: string;
  phone: string;
  city: string;
  amount: number;
  rate: number;
  term: number;
  date: string;
  status: string;
};

const columns = [
  ['ID заявки', 17],
  ['Дата', 21],
  ['Клиент', 34],
  ['Телефон', 24],
  ['Город', 24],
  ['Сумма кредита, ₽', 24],
  ['Ставка', 14],
  ['Срок, лет', 15],
  ['Статус', 24],
] as const;

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = 'http://schemas.openxmlformats.org/package/2006/relationships';

const styles =
  '<styleSheet xmlns="' +
  main +
  '">' +
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0 &quot;₽&quot;"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF193D70"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border/></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="4"><xf xfId="0"/>' +
  '<xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
  '<xf xfId="0" numFmtId="164" applyNumberFormat="1"/>' +
  '<xf xfId="0" numFmtId="10" applyNumberFormat="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function textCell(value: string, style = 0) {
  // Always serialize user fields as literal text, including phone numbers and "=..." prefixes.
  const text = value
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/_x[\da-f]{4}_/gi, (token) => '_x005F_' + token.slice(1))
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  return (
    '<c t="inlineStr" s="' +
    style +
    '"><is><t xml:space="preserve">' +
    text +
    '</t></is></c>'
  );
}

function numberCell(value: number, style = 0) {
  if (!Number.isFinite(value))
    throw new RangeError('Некорректное число в ипотечной заявке');
  return '<c t="n" s="' + style + '"><v>' + value + '</v></c>';
}

function worksheet(rows: readonly MortgageRow[]) {
  const widths = columns
    .map(
      ([, width], i) =>
        '<col min="' +
        (i + 1) +
        '" max="' +
        (i + 1) +
        '" width="' +
        width +
        '" customWidth="1"/>',
    )
    .join('');
  const header = columns.map(([label]) => textCell(label, 1)).join('');
  const data = rows
    .map(
      (row, i) =>
        '<row r="' +
        (i + 2) +
        '">' +
        textCell(row.id) +
        textCell(row.date) +
        textCell(row.name) +
        textCell(row.phone) +
        textCell(row.city) +
        numberCell(row.amount, 2) +
        numberCell(row.rate / 100, 3) +
        numberCell(row.term) +
        textCell(row.status) +
        '</row>',
    )
    .join('');
  const range = 'A1:I' + (rows.length + 1);
  return (
    '<worksheet xmlns="' +
    main +
    '"><dimension ref="' +
    range +
    '"/>' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="19"/><cols>' +
    widths +
    '</cols>' +
    '<sheetData><row r="1" ht="26" customHeight="1">' +
    header +
    '</row>' +
    data +
    '</sheetData><autoFilter ref="' +
    range +
    '"/></worksheet>'
  );
}

function crc32(bytes: Uint8Array) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

// A small browser-only ZIP with stored entries. Paths are fixed ASCII, XML is UTF-8.
function archive(parts: Record<string, string>) {
  const encoder = new TextEncoder();
  const files = Object.entries(parts).map(([path, body]) => {
    const data = encoder.encode(xml + body);
    return { name: encoder.encode(path), data, crc: crc32(data), offset: 0 };
  });
  const result = new Uint8Array(
    files.reduce(
      (n, file) =>
        n + 30 + file.name.length + file.data.length + 46 + file.name.length,
      22,
    ),
  );
  const view = new DataView(result.buffer);
  let position = 0;
  function word(value: number) {
    view.setUint16(position, value, true);
    position += 2;
  }
  function dword(value: number) {
    view.setUint32(position, value, true);
    position += 4;
  }
  function append(bytes: Uint8Array) {
    result.set(bytes, position);
    position += bytes.length;
  }
  function entry(file: (typeof files)[number], central: boolean) {
    dword(central ? 0x02014b50 : 0x04034b50);
    if (central) word(20);
    word(20); // ZIP version 2.0
    word(0); // flags
    word(0); // no compression
    word(0); // midnight
    word(33); // first valid DOS date
    dword(file.crc);
    dword(file.data.length);
    dword(file.data.length);
    word(file.name.length);
    word(0); // no extra fields
    if (central) {
      word(0); // comment
      word(0); // disk
      word(0); // internal attributes
      dword(0); // external attributes
      dword(file.offset);
    }
    append(file.name);
  }
  for (const file of files) {
    file.offset = position;
    entry(file, false);
    append(file.data);
  }
  const start = position;
  for (const file of files) entry(file, true);
  const size = position - start;
  dword(0x06054b50);
  word(0);
  word(0);
  word(files.length);
  word(files.length);
  dword(size);
  dword(start);
  word(0);
  return result;
}

export function mortgageWorkbook(
  rows: readonly MortgageRow[],
): Uint8Array<ArrayBuffer> {
  const sheetType =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  return archive({
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="' +
      sheetType +
      'sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="' +
      sheetType +
      'worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="' +
      sheetType +
      'styles+xml"/></Types>',
    '_rels/.rels':
      '<Relationships xmlns="' +
      rels +
      '"><Relationship Id="rId1" Type="' +
      office +
      '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':
      '<workbook xmlns="' +
      main +
      '" xmlns:r="' +
      office +
      '">' +
      '<sheets><sheet name="Ипотечные заявки" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships xmlns="' +
      rels +
      '">' +
      '<Relationship Id="rId1" Type="' +
      office +
      '/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="' +
      office +
      '/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': styles,
    'xl/worksheets/sheet1.xml': worksheet(rows),
  });
}
