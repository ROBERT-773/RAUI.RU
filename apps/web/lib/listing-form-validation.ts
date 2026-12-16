import {
  isListingScenario,
  listingMeasurementIssues,
  listingTermsIssues,
} from '@raui/types/product';
import { descriptionError } from '@raui/config/listing-text';
import {
  isPositiveCountField,
  listingAreaError,
  listingAttributeName,
} from './listing-attribute-fields';
import {
  externalMediaError,
  listingMediaFields,
  type ListingExternalMedia,
} from './listing-external-media';
import { commissionIssue } from './partner-commission';
import { readRoomDetails } from './listing-room-details';
import { newBuildYear } from './new-build-facts';

export type FieldIssues = Record<string, string>;

export function usesApartmentSteps(
  deal: string | null | undefined,
  category: string | null | undefined,
): boolean {
  return isListingScenario(deal, category);
}

type Field = {
  code: string;
  name: string;
  kind: string;
  options: string[];
  required: boolean;
};

export function buildingMetricIssue(
  code: string,
  value: string,
  savedBuildingYear?: unknown,
) {
  if (!value) return;
  if (code === 'building_year') {
    if (!/^[1-9]\d{3}$/.test(value))
      return 'Укажите год постройки четырьмя цифрами.';
    // Let an existing historic property keep its recorded year. The planned
    // completion of a new build is a separate field with its own API range.
    if (
      value !== String(savedBuildingYear) &&
      (Number(value) < 1800 || Number(value) > 2030)
    )
      return 'Укажите год постройки от 1800 до 2030.';
  }
  if (code === 'ceiling_height') {
    const height = value.replace(',', '.');
    if (
      !/^(?:\d+|\d*\.\d+)$/.test(height) ||
      !Number.isFinite(Number(height)) ||
      Number(height) <= 0
    )
      return 'Укажите высоту потолков больше нуля в метрах.';
  }
}

export function attributeIssues(
  fields: Field[],
  values: Record<string, unknown>,
  commercialLand: boolean,
  savedBuildingYear?: unknown,
) {
  const issues: FieldIssues = {};
  for (const field of fields) {
    if (field.required && !String(values[field.code] ?? '').trim())
      issues[field.code] =
        'Заполните: ' + listingAttributeName(field, commercialLand);
  }
  for (const field of fields) {
    const value = String(values[field.code] ?? '').trim();
    const name = listingAttributeName(field, commercialLand);
    if (!value) continue;
    if (
      field.kind === 'number' &&
      (field.code === 'building_year' || field.code === 'ceiling_height')
    ) {
      const issue = buildingMetricIssue(field.code, value, savedBuildingYear);
      if (issue) issues[field.code] = issue;
      continue;
    }
    const areaError = listingAreaError([field], values, commercialLand);
    if (areaError) issues[field.code] = areaError;
    else if (field.kind === 'number' && !Number.isFinite(Number(value)))
      issues[field.code] = 'Введите число в поле «' + name + '».';
    else if (
      isPositiveCountField(field.code) &&
      (!Number.isSafeInteger(Number(value)) || Number(value) < 1)
    )
      issues[field.code] = 'Укажите целое число от 1 в поле «' + name + '».';
    else if (field.code === 'new_build_completion_year' && !newBuildYear(value))
      issues[field.code] = 'Укажите год сдачи от 1900 до 2200.';
    else if (
      field.code === 'new_build_completion_quarter' &&
      ![1, 2, 3, 4].includes(Number(value))
    )
      issues[field.code] = 'Укажите квартал с 1 по 4.';
    else if (
      (field.kind === 'enum' && !field.options.includes(value)) ||
      (field.kind === 'boolean' && !['false', 'true'].includes(value))
    )
      issues[field.code] = 'Выберите значение в поле «' + name + '».';
    else if (field.kind === 'string' && value.length > 2000)
      issues[field.code] =
        'Сократите значение в поле «' + name + '» до 2000 символов.';
  }
  const has = (code: string) =>
    fields.some((field) => field.code === code) &&
    String(values[code] ?? '').trim() !== '';
  if (
    has('rooms_for_rent') &&
    has('rooms_in_apartment') &&
    !issues.rooms_for_rent &&
    !issues.rooms_in_apartment &&
    Number(values.rooms_for_rent) > Number(values.rooms_in_apartment)
  )
    issues.rooms_for_rent =
      'Сдаваемых комнат не может быть больше, чем комнат в квартире.';
  if (
    has('new_build_completion_quarter') &&
    !issues.new_build_completion_quarter &&
    !has('new_build_completion_year')
  )
    issues.new_build_completion_year =
      'Укажите год сдачи для выбранного квартала.';
  if (has('room_details')) {
    const rooms = readRoomDetails(values.room_details);
    if (has('rooms') && rooms.length > Number(values.rooms))
      issues.room_details =
        'Уберите сведения о комнатах сверх указанного количества.';
    else if (
      has('area') &&
      rooms.reduce((sum, room) => sum + (room.area ?? 0), 0) >
        Number(values.area) + 0.01
    )
      issues.room_details =
        'Сумма площадей комнат не может превышать площадь объекта.';
  }
  if (
    has('kitchen_area') &&
    (Number(values.kitchen_area) < 0 ||
      (has('area') && Number(values.kitchen_area) > Number(values.area)))
  )
    issues.kitchen_area =
      'Площадь кухни должна быть от нуля до общей площади объекта.';
  if (
    has('bathroom_area') &&
    (Number(values.bathroom_area) < 0 ||
      (has('area') && Number(values.bathroom_area) > Number(values.area)))
  )
    issues.bathroom_area =
      'Площадь санузлов должна быть от нуля до общей площади объекта.';
  if (
    has('floor') &&
    has('floors') &&
    Number(values.floor) > Number(values.floors)
  )
    issues.floor = 'Этаж не может быть больше количества этажей в доме.';
  return {
    ...listingMeasurementIssues(
      Object.fromEntries(fields.map(({ code }) => [code, values[code]])),
    ),
    ...issues,
  };
}

// Geocoding and publication accept a building address, not a flat or room.
// NFKC maps № to No and normalizes full-width digits without changing the input.
const unitNumber =
  /(?:^|[^\p{L}])(?:кв|кв-ра|квартир[аы]|ком|комн|комнат[аы])\.?(?:\s*[:–—-])?(?:\s*(?:№|#|номер|n(?:o\.?)?))?\s*\d/iu;

export function privateAddressField(
  address: string,
  locality: string,
  district: string,
) {
  if (unitNumber.test(address.normalize('NFKC'))) return 'address';
  if (unitNumber.test(locality.normalize('NFKC'))) return 'locality';
  if (unitNumber.test(district.normalize('NFKC'))) return 'district';
}

export function locationIssues(
  address: string,
  locality: string,
  longitude: string,
  latitude: string,
) {
  const issues: FieldIssues = {};
  if (address.trim().length < 3 || address.trim().length > 500)
    issues.address = 'Введите адрес длиной от 3 до 500 символов.';
  if (!locality.trim() || locality.trim().length > 100)
    issues.locality = 'Укажите населённый пункт (до 100 символов).';
  if (
    !longitude.trim() ||
    !Number.isFinite(Number(longitude)) ||
    Math.abs(Number(longitude)) > 180
  )
    issues.longitude = 'Укажите долготу от −180 до 180.';
  if (
    !latitude.trim() ||
    !Number.isFinite(Number(latitude)) ||
    Math.abs(Number(latitude)) > 90
  )
    issues.latitude = 'Укажите широту от −90 до 90.';
  return issues;
}

export function offerIssues(title: string, price: number) {
  const issues: FieldIssues = {};
  const problem = descriptionError(title);
  if (problem) issues.title = problem;
  else if (title.trim() && title.trim().length < 3)
    issues.title = 'Введите заголовок длиной не менее трёх символов.';
  else if (title.trim().length > 200)
    issues.title = 'Сократите заголовок до 200 символов.';
  if (!Number.isFinite(price) || price <= 0)
    issues.price = 'Укажите цену больше нуля.';
  else if (
    price > 99_999_999_999_999 ||
    Math.round(price * 100) / 100 !== price
  )
    issues.price =
      'Укажите цену до 99 999 999 999 999 ₽ с точностью до копеек.';
  return issues;
}

import { supportsGuestTerms } from './rental-facts';

export function termsIssues(
  deal: string,
  terms: Record<string, unknown>,
  media: ListingExternalMedia,
  forPublication = false,
  category?: string,
) {
  const issues: FieldIssues = {};
  const number = (
    key: string,
    min: number,
    max: number,
    integer: boolean,
    message: string,
  ) => {
    if (terms[key] === undefined) return;
    const value = Number(terms[key]);
    if (
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (integer && !Number.isInteger(value))
    )
      issues[key] = message;
  };
  if (deal === 'sale') {
    const reason = commissionIssue(
      terms.partnerCommissionType,
      terms.partnerCommissionAmount,
    );
    if (reason) issues.partnerCommissionAmount = reason;
  }
  if (deal !== 'sale')
    number(
      'deposit',
      0,
      999999999,
      false,
      'Укажите залог от 0 до 999 999 999 ₽.',
    );
  if (deal === 'long_rent' || deal === 'sale') {
    if (
      forPublication &&
      terms.commissionMode === 'fixed' &&
      terms.commissionFixed === undefined
    )
      issues.commissionFixed =
        'Укажите сумму комиссии в рублях или выберите «Без комиссии».';
    if (
      forPublication &&
      terms.commissionMode === 'percent' &&
      terms.commission === undefined
    )
      issues.commission =
        'Укажите размер комиссии в процентах или выберите «Без комиссии».';
    number(
      'commissionFixed',
      0.01,
      999999999,
      false,
      'Укажите фиксированную комиссию в рублях.',
    );
    number('commission', 0, 100, false, 'Укажите комиссию от 0 до 100%.');
    const value = Number(terms.commission);
    if (
      !issues.commission &&
      terms.commission !== undefined &&
      Math.round(value * 100) / 100 !== value
    )
      issues.commission =
        'Укажите комиссию с точностью до сотых долей процента.';
  }
  if (deal === 'short_rent') {
    const residence = supportsGuestTerms(category);
    const from = residence ? 'заезда' : 'начала периода';
    const until = residence ? 'выезда' : 'окончания периода';
    if (residence) {
      number('minimumNights', 1, 365, true, 'Укажите от 1 до 365 ночей.');
      number('guestCapacity', 1, 9999, true, 'Укажите от 1 до 9999 гостей.');
    }
    for (const key of ['availableFrom', 'availableUntil']) {
      if (!terms[key]) continue;
      const value = String(terms[key]);
      const date = new Date(value + 'T00:00:00Z');
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== value
      )
        issues[key] =
          key === 'availableFrom'
            ? 'Укажите корректную дату ' + from + '.'
            : 'Укажите корректную дату ' + until + '.';
    }
    if (terms.availableUntil && !terms.availableFrom)
      issues.availableFrom = 'Укажите дату ' + from + '.';
    if (terms.availableFrom && !terms.availableUntil)
      issues.availableUntil = 'Укажите дату ' + until + '.';
    if (
      terms.availableFrom &&
      terms.availableUntil &&
      String(terms.availableUntil) <= String(terms.availableFrom)
    )
      issues.availableUntil = residence
        ? 'Выберите дату выезда позже даты заезда.'
        : 'Конец периода должен быть позже начала.';
  }
  for (const { key } of listingMediaFields) {
    if (!media[key]) continue;
    const error = externalMediaError({ [key]: media[key] });
    if (error) issues[key] = error;
  }
  return {
    ...listingTermsIssues(deal, category ?? '', terms, forPublication),
    ...issues,
  };
}
