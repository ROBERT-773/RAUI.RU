import { domainToUnicode } from 'node:url';
import {
  prohibitedText as classify,
  type ProhibitedCategory,
} from '@raui/config/listing-text';

export type { ProhibitedCategory };

export function prohibitedText(
  input: string,
  partnerBankHosts?: ReadonlySet<string>,
): ProhibitedCategory | null {
  return classify(input, partnerBankHosts, domainToUnicode);
}
