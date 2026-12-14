export type ProhibitedCategory =
  'extremism' | 'weapons' | 'drugs' | 'adult_services' | 'gambling' | 'pyramid';
export function prohibitedText(
  input: string,
  partnerBankHosts?: ReadonlySet<string>,
  decodeHost?: (host: string) => string,
): ProhibitedCategory | null;
export function descriptionError(input: string): string | null;
