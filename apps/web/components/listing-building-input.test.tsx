import { fireEvent, cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import {
  attributeIssues,
  buildingMetricIssue,
} from '../lib/listing-form-validation';
import ListingBuildingInput from './listing-building-input';

afterEach(cleanup);

const year = {
  code: 'building_year',
  name: 'Год постройки',
  kind: 'number' as const,
  required: false,
  options: [],
};
const ceiling = { ...year, code: 'ceiling_height', name: 'Высота потолков' };
function Fields({
  controlled,
  initialYear = '',
}: {
  controlled: boolean;
  initialYear?: string;
}) {
  const [values, set] = useState<Record<string, string>>({
    building_year: initialYear,
  });
  return (
    <form>
      {[year, ceiling].map((field) => (
        <ListingBuildingInput
          key={field.code}
          field={field}
          hidden={false}
          value={values[field.code] ?? ''}
          onChange={
            controlled
              ? (code, value) =>
                  set((previous) => ({ ...previous, [code]: value }))
              : undefined
          }
        />
      ))}
    </form>
  );
}

test.each([true, false])(
  'the year mask keeps only four digits, validates the bounds and handles pasted labels (controlled=%s)',
  (controlled) => {
    render(<Fields controlled={controlled} />);
    const input = screen.getByLabelText<HTMLInputElement>('Год постройки');
    const change = (value: string) =>
      fireEvent.change(input, { target: { value } });
    const paste = (text: string) => {
      input.select();
      fireEvent.paste(input, { clipboardData: { getData: () => text } });
    };
    expect(input.inputMode).toBe('numeric');
    expect(input.maxLength).toBe(4);
    change('2А0.2а6');
    expect(input.value).toBe('2026');
    change('1799');
    fireEvent.blur(input);
    expect(input.validity.valid).toBe(false);
    expect(screen.getByRole('alert').textContent).toContain('от 1800 до 2030');
    change('2031');
    expect(input.validity.valid).toBe(false);
    change('2030');
    expect(input.validity.valid).toBe(true);
    paste(' 1800 г.');
    expect(input.value).toBe('1800');
    expect(input.validity.valid).toBe(true);
    paste('1990–1992');
    expect(new FormData(input.form!).get('building_year')).toBe('1800');
    change('');
    expect(input.validity.valid).toBe(true);
  },
);

test.each([true, false])(
  'an old building year survives unrelated edits without allowing a new out-of-range value (controlled=%s)',
  (controlled) => {
    render(<Fields controlled={controlled} initialYear="1784" />);
    const input = screen.getByLabelText<HTMLInputElement>('Год постройки');
    expect(new FormData(input.form!).get('building_year')).toBe('1784');
    expect(input.validity.valid).toBe(true);
    fireEvent.change(input, { target: { value: '1785' } });
    expect(input.validity.valid).toBe(false);
    fireEvent.change(input, { target: { value: '1784' } });
    expect(input.validity.valid).toBe(true);
  },
);

test.each([true, false])(
  'empty height sends nothing until stepping or decimal entry (controlled=%s)',
  (controlled) => {
    render(<Fields controlled={controlled} />);
    const input = screen.getByLabelText<HTMLInputElement>('Высота потолков, м');
    const posted = () => new FormData(input.form!).get('ceiling_height');
    expect(input.placeholder).toBe('2,7');
    expect(input.inputMode).toBe('decimal');
    expect(posted()).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Увеличить высоту/ }));
    expect(posted()).toBe('2.8');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(posted()).toBe('2.6');
    fireEvent.change(input, { target: { value: '3,125' } });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(posted()).toBe('3.225');
    fireEvent.change(input, { target: { value: '2.0' } });
    fireEvent.click(screen.getByRole('button', { name: /Уменьшить высоту/ }));
    expect(posted()).toBe('1.9');
    fireEvent.change(input, { target: { value: '0.1' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(posted()).toBe('0.1');
  },
);

test('construction year has its own bounds and does not change planned completion limits', () => {
  expect(buildingMetricIssue('building_year', '1799')).toBeTruthy();
  expect(buildingMetricIssue('building_year', '2031')).toBeTruthy();
  for (const value of ['1800', '2030', ''])
    expect(buildingMetricIssue('building_year', value)).toBeUndefined();
  expect(
    attributeIssues([year], { building_year: '1784' }, false, 1784),
  ).toEqual({});
  expect(
    attributeIssues([year], { building_year: '1799' }, false, 1784),
  ).toHaveProperty('building_year');
  const planned = { ...year, code: 'new_build_completion_year' };
  for (const value of [1900, 2031, 2200])
    expect(
      attributeIssues([planned], { new_build_completion_year: value }, false),
    ).toEqual({});
  expect(
    attributeIssues([planned], { new_build_completion_year: 2201 }, false),
  ).toHaveProperty('new_build_completion_year');
});
