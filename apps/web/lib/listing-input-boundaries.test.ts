import { expect, test } from 'vitest';
import { attributeIssues, termsIssues } from './listing-form-validation';

function nightlyIssues(terms: Record<string, unknown>, publish = true) {
  return termsIssues('short_rent', terms, {}, publish, 'apartment');
}

test('a nightly apartment draft can omit guests and nights until publication', () => {
  expect(nightlyIssues({}, false)).toEqual({});
  expect(nightlyIssues({})).toEqual({
    guestCapacity: expect.any(String),
    minimumNights: expect.any(String),
  });
});

test.each([
  ['guestCapacity', 9999],
  ['minimumNights', 365],
] as const)(
  'nightly apartment %s accepts the inclusive integer limits',
  (key, max) => {
    const check = (value: number) =>
      nightlyIssues({ guestCapacity: 1, minimumNights: 1, [key]: value });
    expect(check(1)).toEqual({});
    expect(check(max)).toEqual({});
    for (const invalid of [-1, 0, 1.5, max + 1, NaN, Infinity])
      expect(check(invalid)).toEqual({ [key]: expect.any(String) });
  },
);

test('a nightly apartment stay must fit before the departure date', () => {
  const terms = {
    guestCapacity: 1,
    minimumNights: 2,
    availableFrom: '2028-02-28',
  };
  expect(nightlyIssues({ ...terms, availableUntil: '2028-02-29' })).toEqual({
    availableUntil: expect.any(String),
  });
  expect(nightlyIssues({ ...terms, availableUntil: '2028-03-01' })).toEqual({});
});

const apartmentFields = [
  'area',
  'living_area',
  'kitchen_area',
  'bathroom_area',
  'floor',
  'floors',
].map((code) => ({
  code,
  name: code,
  kind: 'number',
  options: [],
  required: ['area', 'floor', 'floors'].includes(code),
}));

function apartmentIssues(values: Record<string, unknown>) {
  return attributeIssues(
    apartmentFields,
    { floor: 1, floors: 1, area: 40.5, ...values },
    false,
  );
}

test('apartment floor allows basement, ground and the top storey but never a higher floor', () => {
  for (const floor of [-1, 0, 19])
    expect(apartmentIssues({ floor, floors: 19 })).toEqual({});
  for (const floor of ['', 0.5, 20, Number.MAX_SAFE_INTEGER + 1])
    expect(apartmentIssues({ floor, floors: 19 })).toEqual({
      floor: expect.any(String),
    });
  for (const floors of ['', -1, 0, 2.5, Number.MAX_SAFE_INTEGER + 1])
    expect(apartmentIssues({ floor: -1, floors })).toEqual({
      floors: expect.any(String),
    });
});

test('apartment total area must be a finite positive number', () => {
  for (const area of [0.01, '48.125'])
    expect(apartmentIssues({ area })).toEqual({});
  for (const area of ['', -1, 0, 'abc', NaN, Infinity])
    expect(apartmentIssues({ area })).toEqual({ area: expect.any(String) });
});

test.each(['living_area', 'kitchen_area', 'bathroom_area'])(
  'apartment %s is optional and cannot exceed the total area',
  (key) => {
    for (const area of ['', 40.5])
      expect(apartmentIssues({ [key]: area })).toEqual({});
    expect(apartmentIssues({ [key]: 40.51 })).toEqual({
      [key]: expect.any(String),
    });
  },
);

test.each(['kitchen_area', 'bathroom_area'])(
  'apartment %s permits zero but rejects a negative area',
  (key) => {
    expect(apartmentIssues({ [key]: 0 })).toEqual({});
    expect(apartmentIssues({ [key]: -0.01 })).toEqual({
      [key]: expect.any(String),
    });
  },
);
