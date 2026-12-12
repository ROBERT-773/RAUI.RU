export const accessibilityLegend = 'Доступная среда';

const accessibilityFeatures = {
  accessible_building_entrance: 'Безбарьерный вход в подъезд',
  accessible_unit_entrance: 'Безбарьерный вход в квартиру',
  accessible_elevator_90cm: 'Лифт с проёмом от 90 см',
  accessibility_lift_platform: 'Подъёмная платформа',
};

const accessibilityDoors = {
  entrance_door_width: 'Входная дверь',
  bathroom_door_width: 'Двери ванной и санузла',
  interior_door_width: 'Двери комнат и кухни',
};

export const accessibilityFieldLabels: Readonly<Record<string, string>> = {
  ...accessibilityFeatures,
  ...accessibilityDoors,
};
export const accessibilityGroups = [
  {
    key: 'entrance',
    label: 'Вход',
    codes: ['accessible_building_entrance', 'accessible_unit_entrance'],
    hint: 'Оцените весь путь до двери. Пороги до 5 см допустимы.',
  },
  {
    key: 'lift',
    label: 'Лифты и подъёмники',
    codes: ['accessible_elevator_90cm', 'accessibility_lift_platform'],
    hint: '',
  },
  {
    key: 'width',
    label: 'Ширина дверных проёмов',
    codes: Object.keys(accessibilityDoors),
    hint: 'Измерьте свободный проход при открытой двери. Для комнат и кухни укажите самый узкий проём.',
  },
];

export const accessibilityWidthLabels: Readonly<Record<string, string>> = {
  cm_62_64: '62–64 см',
  cm_65_69: '65–69 см',
  cm_70_79: '70–79 см',
  cm_80_plus: 'от 80 см',
};

const fieldCodes = Object.keys(accessibilityFieldLabels);

export function isAccessibilityField(code: string): boolean {
  return Object.hasOwn(accessibilityFieldLabels, code);
}

export function accessibilityFields<T extends { code: string }>(
  fields: readonly T[],
): T[] {
  return fieldCodes.flatMap((code) =>
    fields.filter((field) => field.code === code),
  );
}

export function isAccessibilityDoor(code: string): boolean {
  return Object.hasOwn(accessibilityDoors, code);
}

export function isKnownAccessibilityFact(
  code: string,
  value: unknown,
): boolean {
  if (Object.hasOwn(accessibilityFeatures, code))
    return typeof value === 'boolean';
  return (
    isAccessibilityDoor(code) &&
    typeof value === 'string' &&
    Object.hasOwn(accessibilityWidthLabels, value) &&
    (code !== 'entrance_door_width' || value !== 'cm_62_64')
  );
}
