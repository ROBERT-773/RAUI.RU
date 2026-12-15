import { BadRequestException } from '@nestjs/common';
import {
  isListingScenario,
  cleanListingAttributes,
  cleanListingTerms,
  listingModes,
  listingMeasurementIssues,
  listingRequiredFields,
  listingTermsIssues,
  rentalCommissionPayers,
  rentalPrepayments,
  shortRentTimePattern,
} from '@raui/types/product';
import { z } from 'zod';

// Written only by the manual creation endpoint. Older listings and feed imports
// retain their publication contract when renewed or edited.
export const manualListingVersion = 2;
export const manualDeal = z.enum(listingModes);
const amount = z.number().max(99_999_999_999_999).multipleOf(0.01);
export const commercialRentalFields = z.object({
  commercialVat: z.enum(['included', 'excluded', 'exempt']).optional(),
  commercialExpenses: z.enum(['included', 'separate']).optional(),
  commercialExpenseAmount: amount.nonnegative().optional(),
  commercialRatePerMetre: amount.positive().optional(),
});
export const commercialRentalProperties = z.toJSONSchema(
  commercialRentalFields,
  {
    io: 'input',
  },
).properties;

const shortRentTime = {
  type: 'string',
  pattern: shortRentTimePattern.source,
  description: 'Local time (HH:mm), short-term residential rentals only.',
};
export const shortRentTimeProperties = {
  checkInTime: { ...shortRentTime, example: '14:00' },
  checkOutTime: { ...shortRentTime, example: '12:00' },
};

export const rentalPaymentProperties = {
  vacantFrom: {
    type: 'string',
    format: 'date',
    example: '2028-02-29',
    description:
      'Optional calendar date when a long-term rental apartment becomes vacant.',
  },
  commissionPayer: {
    type: 'string',
    enum: [...rentalCommissionPayers],
    description:
      'Payer of a positive long-term housing rental commission. Omit for a zero fee.',
  },
  commission: { type: 'number', minimum: 0, maximum: 100 },
  commissionFixed: {
    type: 'number',
    minimum: 0.01,
    maximum: 999999999,
    multipleOf: 0.01,
  },
  utilitiesIncluded: {
    type: 'boolean',
    description:
      'Required to publish a new long-term housing rental unless utilitiesByMeter is true.',
  },
  utilitiesByMeter: { type: 'boolean' },
  utilitiesFullBill: {
    type: 'boolean',
    enum: [true],
    description:
      'Tenant pays the full bill. Only for long-term apartment rentals with utilitiesIncluded=false.',
  },
  prepayment: { type: 'string', enum: [...rentalPrepayments] },
};

// Internal to the seller and moderation. Do not spread into public rentalTerms.
export const rentalPartnerProperties = {
  rentalPartnerBonusPercent: {
    type: 'number',
    minimum: 0,
    maximum: 100,
    multipleOf: 0.01,
    description:
      'Optional broker bonus for long-term apartment rentals by agents and agencies.',
  },
};

type Answers = Record<string, unknown>;

export function cleanManualTerms(
  deal: string,
  category: string,
  terms: Answers,
) {
  const cleaned = cleanListingTerms(deal, category, terms);
  // The media links are managed by a separate endpoint, independent of the deal.
  if (Object.hasOwn(terms, 'externalMedia'))
    cleaned.externalMedia = terms.externalMedia;
  return cleaned;
}

const rentalDates = z.iso.date();
const rentalGuestCount = z.number().int().min(1).max(9999);
const rentalNights = z.number().int().min(1).max(365);
const saleType = z.enum(['direct', 'alternative']);

export function requireManualScenario(deal: string, category: string) {
  if (!isListingScenario(deal, category))
    throw new BadRequestException({
      message: 'Выберите доступный для этого объекта тип сделки.',
      fields: [
        {
          path: 'dealType',
          message: 'Тип сделки недоступен для этого объекта.',
        },
      ],
    });
}

function requireValidAnswers(field: string, issues: Record<string, string>) {
  const fields = Object.entries(issues).map(([key, message]) => ({
    path: field + '.' + key,
    message,
  }));
  if (fields.length)
    throw new BadRequestException({ message: fields[0]!.message, fields });
}

export function manualTermIssues(
  deal: string,
  category: string,
  terms: Answers,
  publish: boolean,
  previous?: Answers,
) {
  const issues = listingTermsIssues(deal, category, terms, publish);
  const cleaned = cleanManualTerms(deal, category, terms);
  const previouslyVisible =
    previous && cleanManualTerms(deal, category, previous);
  if (
    terms.saleType !== undefined &&
    !saleType.safeParse(terms.saleType).success
  )
    issues.saleType = 'Проверьте тип продажи.';
  if (deal === 'short_rent') {
    const {
      availableFrom: from,
      availableUntil: until,
      guestCapacity,
      minimumNights,
    } = terms;
    if (
      guestCapacity !== undefined &&
      !rentalGuestCount.safeParse(guestCapacity).success
    )
      issues.guestCapacity = 'Укажите целое число гостей от 1 до 9 999.';
    if (
      minimumNights !== undefined &&
      !rentalNights.safeParse(minimumNights).success
    )
      issues.minimumNights = 'Укажите целое число ночей от 1 до 365.';
    if (
      (from !== undefined && !rentalDates.safeParse(from).success) ||
      (until !== undefined && !rentalDates.safeParse(until).success) ||
      (from !== undefined &&
        until !== undefined &&
        String(from) >= String(until)) ||
      (publish && (from === undefined) !== (until === undefined))
    )
      issues.availableUntil =
        'Укажите обе даты. Дата выезда должна быть позже даты заезда.';
  }
  for (const [key, value] of Object.entries(terms)) {
    if (!Object.hasOwn(cleaned, key)) {
      if (
        previouslyVisible &&
        previous?.[key] === value &&
        !Object.hasOwn(previouslyVisible, key)
      )
        delete issues[key];
      else
        issues[key] = 'Условие недоступно для этого типа сделки или объекта.';
    }
  }
  return issues;
}

export function requireManualTerms(
  deal: string,
  category: string,
  terms: Answers,
  publish = false,
  previous?: Answers,
  requireUtilities = true,
) {
  const issues = manualTermIssues(deal, category, terms, publish, previous);
  // An older manual listing can renew without inventing a utility agreement.
  if (
    !requireUtilities &&
    terms.utilitiesIncluded === undefined &&
    terms.utilitiesByMeter !== true
  )
    delete issues.utilitiesIncluded;
  requireValidAnswers('terms', issues);
}

export function requireManualAttributes(
  deal: string,
  category: string,
  attributes: Answers,
  previous?: Answers,
  // Only definitions actually enabled for this category may block publication.
  publishedDefinitions?: ReadonlyArray<{ code: string }>,
) {
  const visible = cleanListingAttributes(deal, category, attributes);
  const previouslyVisible =
    previous && cleanListingAttributes(deal, category, previous);
  const issues = listingMeasurementIssues(visible);
  if (previous) {
    const old = listingMeasurementIssues(previous);
    for (const code of Object.keys(issues)) {
      if (previous[code] !== attributes[code] || old[code] !== issues[code])
        continue;
      if (code === 'floor' && previous.floors !== attributes.floors) continue;
      if (
        ['room_area', 'living_area'].includes(code) &&
        previous.area !== attributes.area
      )
        continue;
      delete issues[code];
    }
  }
  for (const [code, value] of Object.entries(attributes)) {
    if (
      !Object.hasOwn(visible, code) &&
      (previous?.[code] !== value ||
        !previouslyVisible ||
        Object.hasOwn(previouslyVisible, code))
    )
      issues[code] = 'Характеристика недоступна для этого объекта.';
  }
  if (publishedDefinitions) {
    for (const code of listingRequiredFields(deal, category, attributes)) {
      if (!publishedDefinitions.some((field) => field.code === code)) continue;
      const value = visible[code];
      if (value == null || (typeof value === 'string' && !value.trim()))
        issues[code] = 'Заполните обязательную характеристику объекта.';
    }
  }
  requireValidAnswers('attributes', issues);
}
