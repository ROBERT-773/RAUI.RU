import {
  isCommercialInfrastructureCode,
  listingFieldRule,
  listingDealFieldVisible,
  manualListingDefinition,
} from '@raui/types/product';

export const commercialLand = 'Коммерческая земля';

export function isPositiveCountField(code: string): boolean {
  return (
    code === 'rooms_in_apartment' ||
    code === 'rooms_for_rent' ||
    code === 'country_bedroom_count'
  );
}

export function listingAttributeName(
  field: { code: string; name: string },
  isCommercialLand: boolean,
  category?: string,
) {
  if (field.code === 'commercial_building_use') return 'Тип здания';
  if (field.code === 'land_status') return 'Разрешённое использование';
  if (field.code === 'country_house_material') return 'Материал стен';
  if (
    field.code === 'building_type' &&
    (category === 'commercial' || category === 'parking')
  )
    return 'Тип здания';
  if (field.code === 'area') {
    if (isCommercialLand) return 'Площадь участка, м²';
    if (category === 'room') return 'Общая площадь, м²';
  }
  return field.name;
}

export function listingAreaError(
  fields: readonly { code: string; name: string }[],
  attributes: Record<string, unknown>,
  isCommercialLand: boolean,
) {
  const field = fields.find(({ code }) => {
    if (code !== 'area' && code !== 'land_area' && code !== 'room_area')
      return false;
    const value = attributes[code];
    return (
      (typeof value === 'number' ||
        (typeof value === 'string' && value !== '')) &&
      Number(value) <= 0
    );
  });
  if (!field) return;
  return `Укажите значение больше нуля в поле «${listingAttributeName(field, isCommercialLand)}».`;
}

export function dealAttributeFields<T extends { code: string }>(
  fields: T[],
  deal: string,
): T[] {
  return fields.filter(({ code }) => listingDealFieldVisible(deal, code));
}

export function listingAttributeFields<
  T extends { code: string; required: boolean },
>(
  category: string,
  fields: T[],
  commercialType?: unknown,
  answers: Readonly<Record<string, unknown>> = {},
  deal = '',
): T[] {
  const house = category === 'house' || category === 'townhouse';
  const has = (code: string) => fields.some((field) => field.code === code);
  const omit = new Set<string>();
  // A legacy yes/no cannot be converted into a specific utility type.
  // Keep the answered control for existing drafts, including an explicit "no".
  const preferDetail = (legacy: string, detail: string) => {
    if (!has(legacy) || !has(detail)) return;
    const answered = (key: string) =>
      answers[key] != null && answers[key] !== '';
    const required = (key: string) =>
      fields.some((f) => f.code === key && f.required);
    if (required(legacy) && required(detail)) return;
    const useLegacy =
      required(legacy) ||
      (!required(detail) && answered(legacy) && !answered(detail));
    omit.add(useLegacy ? detail : legacy);
  };
  if (house || category === 'land')
    preferDetail('gas_supply', 'country_gas_source');
  if (house) {
    preferDetail('heating', 'country_heating_type');
    preferDetail('bathroom', 'country_indoor_bathroom');
  }
  const values = {
    ...answers,
    commercial_property_type:
      commercialType ?? answers.commercial_property_type,
  };
  return fields.flatMap((definition) => {
    const field = manualListingDefinition(category, definition);
    const { code, required } = field;
    const rule = listingFieldRule(deal, category, code, values);
    if (!rule.visible) return [];
    if (!required) {
      if (omit.has(code)) return [];
      if (house && code === 'building_type' && has('country_house_material'))
        return [];
      if (
        category === 'commercial' &&
        ((code === 'parking' && has('commercial_has_parking')) ||
          (code === 'renovation' && has('commercial_finish')) ||
          (code === 'building_type' && has('commercial_building_use')))
      )
        return [];
      if (
        category === 'room' &&
        ((code === 'rooms' && has('rooms_in_apartment')) ||
          (code === 'living_area' && has('room_area')))
      )
        return [];
      if (
        category === 'parking' &&
        code === 'parking' &&
        has('parking_facility_type')
      )
        return [];
    }
    return [rule.required && !required ? { ...field, required: true } : field];
  });
}

export function publicListingAttributeEntries(
  attributes: Readonly<Record<string, unknown>>,
  category: string,
  deal: string,
) {
  return Object.entries(attributes).filter(([code, value]) => {
    if (
      value == null ||
      value === '' ||
      !listingFieldRule(deal, category, code, attributes).visible
    )
      return false;
    return !isCommercialInfrastructureCode(code) || value === true;
  });
}
