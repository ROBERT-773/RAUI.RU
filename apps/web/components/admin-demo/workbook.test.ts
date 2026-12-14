import { crc32 } from 'node:zlib';
import { expect, test } from 'vitest';
import { mortgageWorkbook, type MortgageRow } from './workbook';

const sample: MortgageRow = {
  id: '00042',
  date: '14.12.2026',
  name: 'Ирина',
  phone: '+7 (000) 111-22-33',
  city: 'Москва',
  amount: 9750000,
  rate: 15.5,
  term: 20,
  status: 'В работе',
};

// Read parts via the ZIP central directory, independently verifying offsets and CRCs.
function sheet(rows: MortgageRow[]) {
  const bytes = mortgageWorkbook(rows);
  const view = new DataView(bytes.buffer);
  const decoder = new TextDecoder();
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  let index = view.getUint32(end + 16, true);
  const parts = new Map<string, Document>();
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    expect(view.getUint32(index, true)).toBe(0x02014b50);
    const offset = view.getUint32(index + 42, true);
    expect(view.getUint32(offset, true)).toBe(0x04034b50);
    const length = view.getUint16(index + 28, true);
    const name = decoder.decode(
      bytes.subarray(index + 46, index + 46 + length),
    );
    const start = offset + 30 + view.getUint16(offset + 26, true);
    const body = bytes.subarray(
      start,
      start + view.getUint32(index + 24, true),
    );
    expect(crc32(body)).toBe(view.getUint32(index + 16, true));
    const doc = new DOMParser().parseFromString(
      decoder.decode(body),
      'application/xml',
    );
    expect(doc.querySelector('parsererror')).toBeNull();
    parts.set(name, doc);
    index += 46 + length;
  }
  expect(index).toBe(end);
  expect(
    parts.get('xl/workbook.xml')?.querySelector('sheet')?.getAttribute('name'),
  ).toBe('Ипотечные заявки');
  return parts.get('xl/worksheets/sheet1.xml')!;
}

test('exports filtered applications with frozen headers, text identifiers and numeric rubles, rate and term', () => {
  const doc = sheet([sample, { ...sample, id: '00043', rate: 0 }]);
  expect(doc.querySelector('pane')?.getAttribute('state')).toBe('frozen');
  expect(doc.querySelector('autoFilter')?.getAttribute('ref')).toBe('A1:I3');
  const rows = doc.querySelectorAll('row');
  expect(rows).toHaveLength(3);
  expect(rows[0]?.textContent).toContain('Сумма кредита');
  const cells = Array.from(rows[1]!.children);
  expect(cells.map((cell) => cell.textContent)).toEqual([
    '00042',
    sample.date,
    sample.name,
    sample.phone,
    sample.city,
    '9750000',
    '0.155',
    '20',
    sample.status,
  ]);
  expect(cells.map((cell) => cell.getAttribute('t'))).toEqual([
    'inlineStr',
    'inlineStr',
    'inlineStr',
    'inlineStr',
    'inlineStr',
    'n',
    'n',
    'n',
    'inlineStr',
  ]);
  expect(rows[2]?.children[6]?.textContent).toBe('0');
});

test('serializes user text literally and prevents new XML elements or formulas', () => {
  const value = '=1+1</t></is></c><c><f>2+2</f></c>&';
  const doc = sheet([
    { ...sample, name: value, city: 'Москва' + String.fromCharCode(0) },
  ]);
  expect(doc.querySelector('f')).toBeNull();
  const cells = doc.querySelectorAll('row')[1]!.children;
  expect(cells[2]?.textContent).toBe(value);
  expect(cells[2]?.getAttribute('t')).toBe('inlineStr');
  expect(cells[4]?.textContent).toBe('Москва');
});

test('keeps headers on an empty export and fails on invalid numbers', () => {
  expect(sheet([]).querySelector('autoFilter')?.getAttribute('ref')).toBe(
    'A1:I1',
  );
  expect(() => mortgageWorkbook([{ ...sample, amount: Infinity }])).toThrow(
    RangeError,
  );
});
