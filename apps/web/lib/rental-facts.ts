import {
  isLongRentHousing,
  isRentalCommissionPayer,
  isShortRentTime,
  isVacantFrom,
  shortRentTimeKeys,
  longRentDurations,
  rentalPrepayments,
  listingTermVisible,
  supportsCommercialLeaseType,
  supportsHouseOffer,
  supportsLongRentDuration,
  type LongRentDuration,
  type PublicRentalTerms,
  type RentalCommissionPayer,
} from '@raui/types/product';
import {
  attributeValue,
  commercialLeaseTypeLabels,
  houseOfferFieldLabel,
  houseOfferLabels,
  readCommercialLeaseType,
  readHouseOffer,
} from './labels';

export const prepaymentOptions = rentalPrepayments;

export const longRentDurationLabels = {
  year_or_longer: 'От года',
  several_months: 'На несколько месяцев',
} satisfies Record<LongRentDuration, string>;

export const rentalCommissionPayerLabels = {
  owner: 'Платит собственник',
  tenant: 'Платит арендатор',
} satisfies Record<RentalCommissionPayer, string>;

export const shortRentTimeLabels = {
  checkInTime: 'Время заезда',
  checkOutTime: 'Время выезда',
} satisfies Record<(typeof shortRentTimeKeys)[number], string>;

export function shortRentTimeFacts(
  terms: PublicRentalTerms | Record<string, unknown> | undefined,
  deal?: string,
  category?: string,
) {
  if (!terms || deal !== 'short_rent') return [];
  return shortRentTimeKeys.flatMap((key) => {
    const value = terms[key];
    return listingTermVisible(deal, category ?? 'apartment', key) &&
      isShortRentTime(value)
      ? [{ label: shortRentTimeLabels[key], value }]
      : [];
  });
}

export const commercialVatLabels = {
  included: 'Включён в ставку',
  excluded: 'Оплачивается сверху',
  exempt: 'Без НДС',
} satisfies Record<NonNullable<PublicRentalTerms['commercialVat']>, string>;
export const commercialExpensesLabels = {
  included: 'Включены в ставку',
  separate: 'Оплачиваются отдельно',
} satisfies Record<
  NonNullable<PublicRentalTerms['commercialExpenses']>,
  string
>;

export function commercialRate(price: unknown, area: unknown) {
  const metres = Number(String(area).replace(',', '.'));
  const value = Number(price);
  if (!(metres > 0) || !(value > 0)) return;
  const rate = Math.round((value / metres) * 100) / 100;
  return Number.isFinite(rate) && rate > 0 ? rate : undefined;
}

function optionLabel(options: Record<string, string>, value: unknown) {
  return typeof value === 'string' && Object.hasOwn(options, value)
    ? options[value]
    : undefined;
}

export function readLongRentDuration(
  value: unknown,
): LongRentDuration | undefined {
  return longRentDurations.find((duration) => duration === value);
}

export function supportsLongRentDurationFilter(
  deal?: string,
  category?: string,
) {
  return (
    deal === 'long_rent' &&
    (category === undefined || supportsLongRentDuration(category))
  );
}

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
        : terms?.prepayment === '3 месяца'
          ? 3
          : 0;
  if (months === 0 || !terms) return null;

  const rent = Number(monthlyRent);
  const { deposit, commission, commissionFixed } = terms;
  if (!Number.isFinite(rent) || rent <= 0 || deposit === undefined) return null;

  const fee =
    terms.commissionPayer === 'owner'
      ? 0
      : (commissionFixed ??
        (commission === undefined
          ? undefined
          : Math.round(rent * commission) / 100));
  if (fee === undefined) return null;

  return Math.round((rent * months + deposit + fee) * 100) / 100;
}

export function formatVacantFrom(value: unknown) {
  if (!isVacantFrom(value)) return;
  return value.split('-').reverse().join('.');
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
  const payer =
    isLongRentHousing(deal ?? '', category ?? 'apartment') &&
    isRentalCommissionPayer(terms.commissionPayer)
      ? rentalCommissionPayerLabels[terms.commissionPayer]
      : undefined;
  const duration = readLongRentDuration(terms.longRentDuration);
  const houseOffer =
    supportsHouseOffer(deal, category) && 'houseOffer' in terms
      ? readHouseOffer(terms.houseOffer)
      : undefined;
  const commercialLeaseType =
    supportsCommercialLeaseType(deal, category) &&
    'commercialLeaseType' in terms
      ? readCommercialLeaseType(terms.commercialLeaseType)
      : undefined;
  const commercial = supportsCommercialLeaseType(deal, category);
  const apartment = deal === 'long_rent' && category === 'apartment';
  const { commercialRatePerMetre, commercialExpenseAmount } = terms;
  return [
    [
      houseOfferFieldLabel(deal),
      houseOffer ? houseOfferLabels[houseOffer] : undefined,
    ],
    [
      'Вид аренды',
      commercialLeaseType
        ? commercialLeaseTypeLabels[commercialLeaseType]
        : undefined,
    ],
    [
      'Ставка',
      commercial &&
      typeof commercialRatePerMetre === 'number' &&
      Number.isFinite(commercialRatePerMetre) &&
      commercialRatePerMetre > 0
        ? commercialRatePerMetre.toLocaleString('ru-RU') + ' ₽/м² в месяц'
        : undefined,
    ],
    [
      'НДС',
      commercial
        ? optionLabel(commercialVatLabels, terms.commercialVat)
        : undefined,
    ],
    [
      'Эксплуатационные расходы',
      commercial
        ? terms.commercialExpenses === 'separate' &&
          typeof commercialExpenseAmount === 'number' &&
          Number.isFinite(commercialExpenseAmount) &&
          commercialExpenseAmount >= 0
          ? commercialExpenseAmount.toLocaleString('ru-RU') +
            ' ₽ в месяц отдельно'
          : optionLabel(commercialExpensesLabels, terms.commercialExpenses)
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
    [
      'Максимум гостей',
      supportsGuestTerms(category) &&
      deal !== 'long_rent' &&
      typeof guestCapacity === 'number'
        ? guestCapacity
        : undefined,
    ],
    ...shortRentTimeFacts(terms, deal, category).map(({ label, value }) => [
      label,
      value,
    ]),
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
      'Дата освобождения',
      apartment ? formatVacantFrom(terms.vacantFrom) : undefined,
    ],
    [
      'Срок аренды',
      deal &&
      listingTermVisible(deal, category ?? '', 'longRentDuration') &&
      duration
        ? longRentDurationLabels[duration]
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
        ? apartment
          ? 'Арендатор оплачивает только по счётчикам'
          : 'Отдельно по счётчикам'
        : apartment && typeof utilitiesIncluded === 'boolean'
          ? utilitiesIncluded
            ? 'Включены в стоимость'
            : terms.utilitiesFullBill === true
              ? 'Арендатор оплачивает всю квитанцию'
              : 'Оплачиваются отдельно'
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
      from < until &&
      (!minimumNights ||
        (until.getTime() - from.getTime()) / 86400000 >= Number(minimumNights))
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
          : [
              payer,
              commissionAmount.toLocaleString('ru-RU') + ' ' + commissionUnit,
            ]
              .filter(Boolean)
              .join(' · ')
        : undefined,
    ],
    [
      'Коммунальные платежи включены',
      !apartment &&
      deal !== 'short_rent' &&
      terms.utilitiesByMeter !== true &&
      typeof utilitiesIncluded === 'boolean'
        ? attributeValue(utilitiesIncluded)
        : undefined,
    ],
  ].flatMap(([label, value]) =>
    typeof label === 'string' && value !== undefined ? [{ label, value }] : [],
  );
}
