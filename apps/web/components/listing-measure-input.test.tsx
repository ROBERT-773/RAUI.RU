import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import ListingMeasureInput from './listing-measure-input';

afterEach(cleanup);

test('roubles hide zero kopecks on restore and blur without rounding edits', () => {
  function Price() {
    const [value, setValue] = useState('35000.00');
    return (
      <ListingMeasureInput
        kind="price"
        value={value}
        onValueChange={setValue}
      />
    );
  }
  render(<Price />);
  const field = screen.getByRole<HTMLInputElement>('textbox');
  expect(field.value).toBe('35 000');
  fireEvent.change(field, { target: { value: '42 000,00 ₽' } });
  expect(field.value).toBe('42 000,00');
  fireEvent.blur(field);
  expect(field.value).toBe('42 000');
  fireEvent.change(field, { target: { value: '42 000,05' } });
  fireEvent.blur(field);
  expect(field.value).toBe('42 000,05');
  fireEvent.change(field, { target: { value: '' } });
  expect(field.value).toBe('');
});

test('a deposit groups thousands, permits zero and validates the limit without clamping', () => {
  const onChange = vi.fn();
  function Deposit() {
    const [value, setValue] = useState('');
    return (
      <ListingMeasureInput
        kind="price"
        min={0}
        max={999999999}
        aria-label="Залог, ₽"
        value={value}
        onValueChange={(raw) => {
          setValue(raw);
          onChange(raw);
        }}
      />
    );
  }
  render(<Deposit />);
  const field = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Залог, ₽',
  });
  expect(field.inputMode).toBe('numeric');
  fireEvent.change(field, { target: { value: '1\u202f000\u00a0000,05 ₽' } });
  expect(field.value).toBe('1 000 000,05');
  expect(onChange).toHaveBeenLastCalledWith('1000000.05');
  expect(field.checkValidity()).toBe(true);
  fireEvent.change(field, { target: { value: '1000000000' } });
  expect(field.value).toBe('1 000 000 000');
  expect(field.checkValidity()).toBe(false);
  fireEvent.change(field, { target: { value: '0' } });
  expect(field.checkValidity()).toBe(true);
});

test('a numeric commission retains fractional input, accepts % and delegates blur', () => {
  const onBlur = vi.fn();
  function Commission() {
    const [amount, setAmount] = useState<number>();
    return (
      <ListingMeasureInput
        kind="price"
        unit="%"
        min={0.01}
        max={100}
        value={String(amount ?? '')}
        onValueChange={(raw) => setAmount(Number(raw) || undefined)}
        onBlur={onBlur}
      />
    );
  }
  render(<Commission />);
  const field = screen.getByRole<HTMLInputElement>('textbox');
  expect(field.parentElement?.querySelector('[data-unit="%"]')).toBeTruthy();
  for (const value of ['0', '0,', '0,0', '0,05']) {
    fireEvent.change(field, { target: { value } });
    expect(field.value).toBe(value);
  }
  expect(field.checkValidity()).toBe(true);
  fireEvent.change(field, { target: { value: '101%' } });
  expect(field.checkValidity()).toBe(false);
  fireEvent.change(field, { target: { value: '10.05%' } });
  expect(field.value).toBe('10,05');
  expect(field.checkValidity()).toBe(true);
  fireEvent.blur(field);
  expect(onBlur).toHaveBeenCalledOnce();
});
