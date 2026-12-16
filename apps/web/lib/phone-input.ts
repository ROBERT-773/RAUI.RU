export function normalizePhoneInput(value: string) {
  const compact = value.replace(/[\s()-]/g, '');
  if (/^[78]\d{10}$/.test(compact)) return '+7' + compact.slice(1);
  if (/^\d{10}$/.test(compact)) return '+7' + compact;
  if (compact.startsWith('+7'))
    return /^\+7\d{10}$/.test(compact) ? compact : null;
  return /^\+[1-9]\d{7,14}$/.test(compact) ? compact : null;
}

export function normalizeSmsPhoneInput(value: string) {
  const phone = normalizePhoneInput(value);
  return phone?.startsWith('+7') ? phone : null;
}

export function editPhoneInput(value: string, afterDefaultPrefix: boolean) {
  if (afterDefaultPrefix && value === '+78') return '+7';
  if (afterDefaultPrefix && value.startsWith('+7+')) return value.slice(2);
  if (value.startsWith('+')) return value;
  if (value === '8') return '+7';
  return (
    normalizePhoneInput(value) ?? (/^9\d*$/.test(value) ? '+7' + value : value)
  );
}

export const invalidPhoneInput =
  'Введите номер с кодом страны, например +7 999 123-45-67.';
export const invalidSmsPhoneInput =
  'Введите +7 и 10 цифр, например +7 999 123-45-67.';

// Keep the literal identifier separately so an ID or email starting with 8 or 9
// still reaches the password form exactly as entered.
export function displayLoginIdentifier(raw: string) {
  // Keep the mixed field neutral until the first digit. Longer IDs are literal.
  if (/^(?:8\d{11,}|9\d{10,})$/.test(raw)) return raw;
  if (/^8[\d ()-]*$/.test(raw)) return '+7' + raw.slice(1);
  if (/^9[\d ()-]*$/.test(raw)) return '+7' + raw;
  return raw;
}

export function editLoginIdentifier(previous: string, next: string) {
  if (displayLoginIdentifier(previous) === previous) return next;
  if (next === '+' && previous === '8') return '';
  if (!next.startsWith('+7')) return next;
  const tail = next.slice(2);
  if (!tail || tail.startsWith('+')) return tail;
  return previous.startsWith('8') ? '8' + tail : tail;
}
