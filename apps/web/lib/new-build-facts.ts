import {
  newBuildCompletionStatuses,
  newBuildFinishes,
  newBuildSaleContracts,
  supportsNewBuildSearch,
  type NewBuildCompletionFilter,
  type NewBuildCompletionStatus,
  type NewBuildFinish,
  type NewBuildSaleContract,
  type PublicNewBuildFacts,
  type SearchDefinition,
} from '@raui/types/product';

export const newBuildStatusLabels = {
  under_construction: 'Строится',
  completed: 'Сдан',
} satisfies Record<NewBuildCompletionStatus, string>;

export const newBuildFinishLabels = {
  none: 'Без отделки',
  pre_fine: 'Предчистовая',
  fine: 'Чистовая',
  fine_with_furniture: 'Чистовая с мебелью',
} satisfies Record<NewBuildFinish, string>;

export const newBuildSaleContractLabels = {
  participation: 'Долевое участие (214-ФЗ)',
  housing_cooperative: 'Договор ЖСК',
  assignment: 'Переуступка',
  preliminary: 'Предварительный договор',
  investment: 'Договор инвестирования',
} satisfies Record<NewBuildSaleContract, string>;

export const newBuildAttributeCodes = [
  'new_build_completion_status',
  'new_build_completion_year',
  'new_build_completion_quarter',
  'new_build_finish',
  'new_build_sale_contract',
] as const;

export function newBuildYear(value: unknown): number | undefined {
  const year =
    typeof value === 'string' || typeof value === 'number'
      ? Number(value)
      : NaN;
  return Number.isInteger(year) && year >= 1900 && year <= 2200
    ? year
    : undefined;
}

export function newBuildCompletion(
  value: unknown,
): NewBuildCompletionFilter | undefined {
  if (!value || typeof value !== 'object') return;
  const { completed, years, fromYear } = value as NewBuildCompletionFilter;
  const exactYears = Array.isArray(years)
    ? [...new Set(years.flatMap((entry) => newBuildYear(entry) ?? []))]
        .sort((a, b) => a - b)
        .slice(0, 25)
    : [];
  const firstYear = newBuildYear(fromYear);
  if (!exactYears.length && firstYear === undefined && completed !== true)
    return;
  return {
    ...(completed === true && { completed: true }),
    ...(exactYears.length && { years: exactYears }),
    ...(firstYear !== undefined && { fromYear: firstYear }),
  };
}

export function newBuildFinishSelection(
  value: unknown,
): NewBuildFinish[] | undefined {
  if (!Array.isArray(value)) return;
  const selected = newBuildFinishes.filter((option) => value.includes(option));
  return selected.length ? selected : undefined;
}

export function newBuildSaleContractSelection(
  value: unknown,
): NewBuildSaleContract[] | undefined {
  if (!Array.isArray(value)) return;
  const selected = newBuildSaleContracts.filter((option) =>
    value.includes(option),
  );
  return selected.length ? selected : undefined;
}

export function normalizeNewBuildFilters(
  definition: SearchDefinition,
): SearchDefinition {
  if (
    definition.newBuildCompletion === undefined &&
    definition.newBuildFinishes === undefined &&
    definition.newBuildSaleContracts === undefined
  )
    return definition;
  const next = { ...definition };
  delete next.newBuildCompletion;
  delete next.newBuildFinishes;
  delete next.newBuildSaleContracts;
  if (!supportsNewBuildSearch(definition)) return next;
  const completion = newBuildCompletion(definition.newBuildCompletion);
  const finishes = newBuildFinishSelection(definition.newBuildFinishes);
  const saleContracts = newBuildSaleContractSelection(
    definition.newBuildSaleContracts,
  );
  if (completion) next.newBuildCompletion = completion;
  if (finishes) next.newBuildFinishes = finishes;
  if (saleContracts) next.newBuildSaleContracts = saleContracts;
  return next;
}

export function newBuildFactsFromAttributes(
  attributes: Record<string, unknown>,
): PublicNewBuildFacts {
  const completionStatus = newBuildCompletionStatuses.find(
    (status) => status === attributes.new_build_completion_status,
  );
  const completionYear = newBuildYear(attributes.new_build_completion_year);
  const quarter = Number(attributes.new_build_completion_quarter);
  const finish = newBuildFinishes.find(
    (value) => value === attributes.new_build_finish,
  );
  const saleContract = newBuildSaleContracts.find(
    (value) => value === attributes.new_build_sale_contract,
  );
  return {
    ...(completionStatus && { completionStatus }),
    ...(completionYear && { completionYear }),
    ...(completionYear &&
      [1, 2, 3, 4].includes(quarter) && { completionQuarter: quarter }),
    ...(finish && { finish }),
    ...(saleContract && { saleContract }),
  };
}

export function displayNewBuildFacts(facts?: PublicNewBuildFacts) {
  const year = facts?.completionYear;
  const quarter = facts?.completionQuarter;
  const status = facts?.completionStatus;
  const finish = facts?.finish;
  const saleContract = facts?.saleContract;
  const completion =
    status === 'completed'
      ? newBuildStatusLabels.completed
      : year
        ? quarter
          ? `${quarter}-й квартал ${year}`
          : String(year)
        : status === 'under_construction'
          ? newBuildStatusLabels.under_construction
          : undefined;
  return {
    completion,
    finish: finish ? newBuildFinishLabels[finish] : undefined,
    saleContract: saleContract
      ? newBuildSaleContractLabels[saleContract]
      : undefined,
  };
}
