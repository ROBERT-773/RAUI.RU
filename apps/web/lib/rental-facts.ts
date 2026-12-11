import type { PublicRentalTerms } from '@raui/types/product';
import { attributeValue } from './labels';

export const prepaymentOptions = [
  'Без предоплаты',
  '1 месяц',
  '2 месяца',
  '3 месяца и более',
] as const satisfies readonly NonNullable<PublicRentalTerms['prepayment']>[];

export function supportsGuestTerms(category?: string) {
  return !category || !['parking', 'land', 'commercial'].includes(category);
}

export function rentalMoveInAmount(
  monthlyRent: string,
  terms?: PublicRentalTerms | null,
) {
  const months =
    terms?.prepayment === '1 месяц'
      ? 1
      : terms?.prepayment === '2 месяца'
        ? 2
        : 0;
  if (months === 0 || !terms) return null;

  const rent = Number(monthlyRent);
  const { deposit, commission, commissionFixed } = terms;
  if (!Number.isFinite(rent) || rent <= 0 || deposit === undefined) return null;

  const fee =
    commissionFixed ??
    (commission === undefined ? undefined : (rent * commission) / 100);
  if (fee === undefined) return null;

  return rent * months + deposit + fee;
}

export function rentalFacts(
  terms: PublicRentalTerms | Record<string, unknown>,
  deal?: string,
  category?: string,
) {
  if (deal === 'sale') return [];
  const {
    availableFrom,
    availableUntil,
    deposit,
    commission,
    commissionFixed,
    utilitiesIncluded,
    guestCapacity,
    minimumNights,
  } = terms;
  const from =
    typeof availableFrom === 'string' ? new Date(availableFrom) : null;
  const until =
    typeof availableUntil === 'string' ? new Date(availableUntil) : null;
  const commissionAmount =
    typeof commissionFixed === 'number' ? commissionFixed : commission;
  const commissionUnit = typeof commissionFixed === 'number' ? '₽' : '%';
  return [
    [
      'Можно с детьми',
      supportsGuestTerms(category) &&
      (terms.childrenPolicy === 'Да' || terms.childrenPolicy === 'Нет')
        ? terms.childrenPolicy
        : undefined,
    ],
    [
      'Можно с животными',
      supportsGuestTerms(category) &&
      (terms.petsPolicy === 'Да' || terms.petsPolicy === 'Нет')
        ? terms.petsPolicy
        : undefined,
    ],
    [
      'Можно курить',
      supportsGuestTerms(category) &&
      (terms.smokingPolicy === 'Да' || terms.smokingPolicy === 'Нет')
        ? terms.smokingPolicy
        : undefined,
    ],
    [
      'Предоплата',
      deal !== 'short_rent' && typeof terms.prepayment === 'string'
        ? terms.prepayment
        : undefined,
    ],
    [
      'Коммунальные платежи',
      deal !== 'short_rent' && terms.utilitiesByMeter === true
        ? 'Отдельно по счётчикам'
        : undefined,
    ],
    [
      supportsGuestTerms(category)
        ? 'Даты заезда и выезда'
        : 'Период доступности',
      deal !== 'long_rent' &&
      from &&
      until &&
      Number.isFinite(from.getTime()) &&
      Number.isFinite(until.getTime()) &&
      from <= until
        ? new Intl.DateTimeFormat('ru-RU', {
            dateStyle: 'long',
            timeZone: 'UTC',
          }).formatRange(from, until)
        : undefined,
    ],
    [
      'Залог',
      typeof deposit === 'number'
        ? deposit.toLocaleString('ru-RU') + ' ₽'
        : undefined,
    ],
    [
      'Комиссия',
      deal !== 'short_rent' && typeof commissionAmount === 'number'
        ? commissionAmount === 0
          ? 'Без комиссии'
          : commissionAmount.toLocaleString('ru-RU') + ' ' + commissionUnit
        : undefined,
    ],
    [
      'Коммунальные платежи включены',
      deal !== 'short_rent' && typeof utilitiesIncluded === 'boolean'
        ? attributeValue(utilitiesIncluded)
        : undefined,
    ],
    [
      'Максимум гостей',
      supportsGuestTerms(category) &&
      deal !== 'long_rent' &&
      typeof guestCapacity === 'number'
        ? guestCapacity
        : undefined,
    ],
    [
      'Минимум ночей',
      supportsGuestTerms(category) &&
      deal !== 'long_rent' &&
      typeof minimumNights === 'number'
        ? minimumNights
        : undefined,
    ],
  ].flatMap(([label, value]) =>
    typeof label === 'string' && value !== undefined ? [{ label, value }] : [],
  );
}
