const rubles = new Intl.NumberFormat('ru-RU');

export function formatMinorRubles(minor: string | number) {
  if (
    typeof minor === 'number'
      ? !Number.isSafeInteger(minor)
      : !/^-?\d+$/.test(minor)
  )
    return 'Сумма недоступна';
  const value = BigInt(minor);
  const absolute = value < 0n ? -value : value;
  const cents = absolute % 100n;
  return (
    (value < 0n ? '−' : '') +
    rubles.format(absolute / 100n) +
    (cents ? ',' + String(cents).padStart(2, '0') : '') +
    '\u00a0₽'
  );
}

const moscow = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Moscow',
});

export function cabinetDate(value: string) {
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) return 'Дата недоступна';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value))
    return new Date(instant).toISOString().slice(0, 10) === value
      ? value.split('-').reverse().join('.')
      : 'Дата недоступна';
  return moscow.format(instant) + ' МСК';
}
