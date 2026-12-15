import { BadRequestException } from '@nestjs/common';
import type { PartnerCommission } from '@raui/types/product';

export function readPartnerCommission(
  terms: Record<string, unknown> | null | undefined,
): PartnerCommission | undefined {
  const type = terms?.partnerCommissionType;
  const amount = terms?.partnerCommissionAmount;
  if (type !== 'percent' && type !== 'fixed') return;
  const maximum = type === 'percent' ? 100 : 99_999_999_999_999;
  if (
    typeof amount !== 'number' ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > maximum ||
    Math.round(amount * 100) / 100 !== amount
  )
    return;
  return { type, amount };
}

export function containsPartnerCommission(
  terms: Record<string, unknown> | undefined,
) {
  return (
    terms &&
    (Object.hasOwn(terms, 'partnerCommissionType') ||
      Object.hasOwn(terms, 'partnerCommissionAmount') ||
      Object.hasOwn(terms, 'rentalPartnerBonusPercent'))
  );
}

export function requireValidPartnerCommission(
  terms: Record<string, unknown>,
  deal: string,
  sellerRole: string,
) {
  if (!containsPartnerCommission(terms)) return;
  const rental = Object.hasOwn(terms, 'rentalPartnerBonusPercent');
  // Category and amount are checked by the shared manual terms validator.
  const valid = rental
    ? deal === 'long_rent' &&
      !Object.hasOwn(terms, 'partnerCommissionType') &&
      !Object.hasOwn(terms, 'partnerCommissionAmount')
    : deal === 'sale' && readPartnerCommission(terms);
  if (!['agent', 'agency'].includes(sellerRole) || !valid) {
    throw new BadRequestException(
      'Проверьте условия вознаграждения риелтору-партнёру.',
    );
  }
}
