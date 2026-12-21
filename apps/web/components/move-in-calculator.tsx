'use client';
import { useState } from 'react';
import {
  rentalMoveInBreakdown,
  rentalNoCommission,
  type PublicRentalTerms,
} from '@raui/types/product';
import { rub } from './listing-public-summary';
import styles from './listing-budget.module.css';

const periods = ['1 месяц', '2 месяца', '3 месяца'] as const;

function amount(text: string) {
  const n = text
    .trim()
    .replace(/[ \u00a0\u202f]/g, '')
    .replace(',', '.');
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(n)) return undefined;
  return Number(n);
}

export default function MoveInCalculator({
  rent,
  terms,
}: {
  rent: string;
  terms?: PublicRentalTerms | undefined;
}) {
  const first = periods.find((m) => m === terms?.prepayment) ?? '';
  const noFee = rentalNoCommission(terms);
  const base = {
    months: first as string,
    deposit: terms?.deposit?.toString() ?? '',
    unit: terms?.commissionFixed !== undefined ? '₽' : '%',
    fee:
      noFee === true
        ? '0'
        : noFee === false
          ? String(terms?.commissionFixed ?? terms?.commission)
          : '',
  };
  const [values, setValues] = useState(base);
  const custom =
    values.deposit !== base.deposit ||
    values.months !== base.months ||
    values.fee !== base.fee ||
    values.unit !== base.unit;
  const prepayment = periods.find((m) => m === values.months);
  const deposit =
    values.deposit === base.deposit ? terms?.deposit : amount(values.deposit);
  const fee =
    values.fee === base.fee && values.unit === base.unit && base.fee !== ''
      ? Number(base.fee)
      : amount(values.fee);
  const invalidFee = fee === undefined || (values.unit === '%' && fee > 100);
  const breakdown =
    deposit === undefined || !prepayment || invalidFee
      ? null
      : rentalMoveInBreakdown(rent, {
          prepayment,
          deposit,
          ...(values.unit === '₽' && fee > 0
            ? { commissionFixed: fee }
            : { commission: fee }),
        });
  const result = breakdown?.total ?? null;
  const field = (name: keyof typeof values) => ({
    value: values[name],
    onChange: (e: { target: { value: string } }) =>
      setValues({ ...values, [name]: e.target.value }),
  });
  const fixed = terms?.commissionPayer === 'owner' && noFee === true;
  return (
    <details className={styles.box}>
      <summary>Рассчитать бюджет заселения</summary>
      <p>
        {rub(Number(rent))} в месяц. Первый месяц уже входит в предоплату. Залог
        учитываем целиком.
      </p>
      {terms?.prepayment && !first && (
        <p>
          В объявлении указано «{terms.prepayment}». Выберите число месяцев
          только для своего примера.
        </p>
      )}
      {fixed && <p>По условиям объявления комиссию платит собственник.</p>}
      {!terms?.commissionPayer && noFee === false && (
        <p>
          Плательщик не указан. В расчёте комиссия отнесена к расходам
          арендатора. Уточните это у автора.
        </p>
      )}
      <div className={styles.fields}>
        <label>
          Предоплата
          <select aria-label="Предоплата" {...field('months')}>
            <option value="">Уточнить</option>
            {periods.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Залог, ₽
          <input
            {...field('deposit')}
            inputMode="decimal"
            placeholder="Не указан"
            aria-invalid={!!values.deposit && deposit === undefined}
          />
        </label>
        <label>
          Комиссия арендатора
          <input
            {...field('fee')}
            inputMode="decimal"
            placeholder="Не указана"
            aria-invalid={!!values.fee && invalidFee}
          />
        </label>
        <label>
          Единица комиссии
          <select
            value={values.unit}
            onChange={(e) =>
              setValues({ ...values, unit: e.target.value, fee: '' })
            }
          >
            <option value="%">% от аренды за месяц</option>
            <option value="₽">₽ за сделку</option>
          </select>
        </label>
      </div>
      <output aria-live="polite">
        {result === null &&
        prepayment &&
        deposit !== undefined &&
        !invalidFee ? (
          'Точную сумму рассчитать нельзя. Уточните платежи у автора.'
        ) : result === null ? (
          values.fee && invalidFee ? (
            'Введите комиссию от 0 до 100 % или сумму в рублях.'
          ) : (
            'Уточните предоплату, залог и комиссию. Если платежа нет, введите 0.'
          )
        ) : (
          <>
            {custom ? 'Ваш пример' : 'По объявлению'} · {rub(result)} при
            заселении
          </>
        )}
      </output>
      {breakdown && (
        <p>
          Аренда {rub(breakdown.prepaid)} + залог {rub(breakdown.deposit)} +
          комиссия {rub(breakdown.fee)}
        </p>
      )}
      <p>
        {terms?.utilitiesIncluded === true
          ? 'Коммунальные платежи включены в аренду.'
          : 'Коммунальные платежи в расчёт не входят.'}
        {terms?.utilitiesByMeter
          ? ' Показания счётчиков уточните отдельно.'
          : ''}{' '}
        Изменения видны только вам.
      </p>
      <button
        type="button"
        className={styles.button}
        onClick={() => setValues(base)}
        disabled={!custom}
      >
        Вернуть условия объявления
      </button>
    </details>
  );
}
