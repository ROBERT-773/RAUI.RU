export function commissionIssue(type: unknown, amount: unknown) {
  if (type === undefined && amount === undefined) return;
  if (type !== 'percent' && type !== 'fixed')
    return 'Выберите процент или фиксированную сумму.';
  const max = type === 'percent' ? 100 : 99_999_999_999_999;
  if (
    typeof amount !== 'number' ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > max ||
    Math.round(amount * 100) / 100 !== amount
  )
    return type === 'percent'
      ? 'Введите процент больше нуля и до 100, с точностью до сотых.'
      : 'Введите сумму вознаграждения в рублях, с точностью до копеек.';
}

const rubles = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
export function displayPartnerCommission(
  type: unknown,
  amount: unknown,
  price: number,
) {
  if (!type || commissionIssue(type, amount) || typeof amount !== 'number')
    return '';
  if (type === 'fixed') return rubles.format(amount);
  const percent = amount.toLocaleString('ru-RU') + '%';
  return Number.isFinite(price) && price > 0
    ? percent + ' от цены · ' + rubles.format((price * amount) / 100)
    : percent + ' от цены';
}
