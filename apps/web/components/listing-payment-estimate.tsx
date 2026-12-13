'use client';
import { useState } from 'react';
import { money } from '../lib/client';

export function monthlyPayment(
  price: number,
  deposit: number,
  years: number,
  ratePercent: number,
) {
  const principal = price - deposit;
  const months = years * 12;
  if (
    ![price, deposit, ratePercent, months].every(Number.isFinite) ||
    deposit < 0 ||
    principal <= 0 ||
    !Number.isInteger(years) ||
    years < 1 ||
    years > 50 ||
    ratePercent < 0 ||
    ratePercent > 100
  )
    return null;
  const rate = ratePercent / 1200;
  return rate
    ? (principal * rate) / -Math.expm1(-months * Math.log1p(rate))
    : principal / months;
}

export default function ListingPaymentEstimate({ price }: { price: number }) {
  const [deposit, setDeposit] = useState('');
  const [years, setYears] = useState('');
  const [rate, setRate] = useState('');
  const amount =
    deposit && years && rate
      ? monthlyPayment(price, Number(deposit), Number(years), Number(rate))
      : null;
  return (
    <details>
      <summary>Рассчитать ипотеку</summary>
      <label>
        Первоначальный взнос, ₽
        <input
          type="number"
          min="0"
          max={price}
          value={deposit}
          onChange={(event) => setDeposit(event.target.value)}
        />
      </label>
      <label>
        Срок, лет
        <input
          type="number"
          min="1"
          max="50"
          value={years}
          onChange={(event) => setYears(event.target.value)}
        />
      </label>
      <label>
        Ставка, % годовых
        <input
          type="number"
          min="0"
          max="100"
          step="any"
          value={rate}
          onChange={(event) => setRate(event.target.value)}
        />
      </label>
      {amount !== null && (
        <output aria-live="polite">
          Примерный платёж {money(Math.round(amount))} в месяц
        </output>
      )}
    </details>
  );
}
