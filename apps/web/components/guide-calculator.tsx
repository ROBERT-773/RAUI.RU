'use client';
import { useState } from 'react';

type Input = {
  key: string;
  label: string;
  min: string;
  max: string;
  step: string;
  value: string;
};
const rub = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
function estimate(form: HTMLFormElement, kind: string) {
  const fields = Array.from(form.querySelectorAll('input'));
  const bad = fields.find(
    (el) => !el.validity.valid || !Number.isFinite(el.valueAsNumber),
  );
  if (bad)
    return bad.validity.valueMissing ? 'Заполните поля' : 'Проверьте значения';
  const value = (name: string) =>
    fields.find((el) => el.name === name)?.valueAsNumber ?? 0;
  const units = value('units'),
    deposit = value('deposit');
  const total =
    value('base') * (kind === 'buy' ? 1 : units) * (1 + value('vat') / 100) +
    deposit +
    value('fee') +
    value('extra');
  const per =
    kind === 'buy'
      ? total / units
      : kind === 'day'
        ? (total - deposit) / units
        : total - deposit;
  if (![total, per].every((n) => Number.isSafeInteger(Math.round(n * 100))))
    return 'Слишком большая сумма';
  return (
    'К оплате ' +
    rub.format(total) +
    (kind === 'buy'
      ? ' · за м² с вложениями '
      : kind === 'day'
        ? ' · за ночь без залога '
        : ' · без залога ') +
    rub.format(per)
  );
}
export default function GuideCalculator({
  inputs,
  kind,
}: {
  inputs: Input[];
  kind: string;
}) {
  const [message, setMessage] = useState('Заполните поля');
  return (
    <form
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        setMessage(estimate(e.currentTarget, kind));
      }}
      onInput={(e) => setMessage(estimate(e.currentTarget, kind))}
      onReset={() => setMessage('Заполните поля')}
    >
      {inputs.map((i) => (
        <label key={i.key}>
          {i.label}
          <input
            type="number"
            required
            name={i.key}
            inputMode={i.step === '1' ? 'numeric' : 'decimal'}
            min={i.min}
            max={i.max}
            step={i.step}
            defaultValue={i.value}
          />
        </label>
      ))}
      <div>
        <output aria-live="polite">{message}</output>
        <button type="reset">Сбросить</button>
      </div>
    </form>
  );
}
