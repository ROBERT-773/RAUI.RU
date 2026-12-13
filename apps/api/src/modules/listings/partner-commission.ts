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
      Object.hasOwn(terms, 'partnerCommissionAmount'))
  );
}

export function requireValidPartnerCommission(
  terms: Record<string, unknown>,
  deal: string,
  sellerRole: string,
) {
  if (!containsPartnerCommission(terms)) return;
  if (
    deal !== 'sale' ||
    !['agent', 'agency'].includes(sellerRole) ||
    !readPartnerCommission(terms)
  ) {
    throw new BadRequestException(
      'Проверьте условия вознаграждения риелтору-партнёру.',
    );
  }
}
