import { BadRequestException } from '@nestjs/common';
import {
  newBuildCompletionStatuses,
  newBuildFinishes,
  newBuildSaleContracts,
  type PublicNewBuildFacts,
} from '@raui/types/product';
import { z } from 'zod';

export const newBuildStatusSchema = z.enum(newBuildCompletionStatuses);
export const newBuildFinishSchema = z.enum(newBuildFinishes);
export const newBuildSaleContractSchema = z.enum(newBuildSaleContracts);
export const newBuildYearSchema = z.number().int().min(1900).max(2200);
const quarterSchema = z.number().int().min(1).max(4);
export const publicNewBuildFactsSchema = z
  .strictObject({
    completionStatus: newBuildStatusSchema.optional(),
    completionYear: newBuildYearSchema.optional(),
    completionQuarter: quarterSchema.optional(),
    finish: newBuildFinishSchema.optional(),
    saleContract: newBuildSaleContractSchema.optional(),
  })
  .describe(
    'Explicit new-build facts. A planned date does not imply completion.',
  );

export const newBuildAttributeSchemas = {
  new_build_completion_status: newBuildStatusSchema,
  new_build_completion_year: newBuildYearSchema,
  new_build_completion_quarter: quarterSchema,
  new_build_finish: newBuildFinishSchema,
  new_build_sale_contract: newBuildSaleContractSchema,
};

export function validateNewBuildAttributes(
  category: string | undefined,
  attributes: Record<string, unknown>,
) {
  for (const [code, schema] of Object.entries(newBuildAttributeSchemas)) {
    if (
      Object.hasOwn(attributes, code) &&
      (category !== 'new_build' || !schema.safeParse(attributes[code]).success)
    )
      throw new BadRequestException(`Invalid attribute: ${code}`);
  }
  if (
    attributes.new_build_completion_quarter !== undefined &&
    attributes.new_build_completion_year === undefined
  )
    throw new BadRequestException('Completion quarter requires a year');
}

export function validNewBuildSaleContract(
  deal: string,
  category: string,
  value: unknown,
) {
  return (
    value === undefined ||
    (deal === 'sale' &&
      category === 'new_build' &&
      newBuildSaleContractSchema.safeParse(value).success)
  );
}

export function validateNewBuildSaleContract(
  deal: string,
  category: string,
  value: unknown,
) {
  if (!validNewBuildSaleContract(deal, category, value))
    throw new BadRequestException(
      'Вид договора можно указать только при продаже новостройки.',
    );
}

export interface NewBuildFactsRow {
  new_build_completion_status?: unknown;
  new_build_completion_year?: unknown;
  new_build_completion_quarter?: unknown;
  new_build_finish?: unknown;
  new_build_sale_contract?: unknown;
}

export const newBuildFactsSelect = `
  new_build.completion_status AS new_build_completion_status,
  new_build.completion_year AS new_build_completion_year,
  new_build.completion_quarter AS new_build_completion_quarter,
  new_build.finish AS new_build_finish,
  new_build.sale_contract AS new_build_sale_contract`;

export function publicNewBuildAttributes(attributes: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(attributes).filter(
      ([code]) => !Object.hasOwn(newBuildAttributeSchemas, code),
    ),
  );
}

export function newBuildFactsOf(
  row: NewBuildFactsRow,
): PublicNewBuildFacts | undefined {
  const completionStatus = newBuildStatusSchema.safeParse(
    row.new_build_completion_status,
  ).data;
  const completionYear = newBuildYearSchema.safeParse(
    row.new_build_completion_year,
  ).data;
  const completionQuarter =
    completionYear === undefined
      ? undefined
      : quarterSchema.safeParse(row.new_build_completion_quarter).data;
  const finish = newBuildFinishSchema.safeParse(row.new_build_finish).data;
  const saleContract = newBuildSaleContractSchema.safeParse(
    row.new_build_sale_contract,
  ).data;
  if (
    completionStatus === undefined &&
    completionYear === undefined &&
    finish === undefined &&
    saleContract === undefined
  )
    return undefined;
  return {
    ...(completionStatus !== undefined && { completionStatus }),
    ...(completionYear !== undefined && { completionYear }),
    ...(completionQuarter !== undefined && { completionQuarter }),
    ...(finish !== undefined && { finish }),
    ...(saleContract !== undefined && { saleContract }),
  };
}
