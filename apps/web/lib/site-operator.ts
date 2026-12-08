export const portalOperator = {
  name: 'ООО «РАУИ»',
  inn: '5008060441',
  ogrn: '1125047019833',
  address:
    '141707, Московская область, г. Долгопрудный, проспект Пацаева, д. 7, корп. 1, офис 2',
} as const;

export const supportContacts = [
  { label: 'info@raui.ru', href: 'mailto:info@raui.ru' },
  { label: '+7 495 211-04-05', href: 'tel:+74952110405' },
] as const;

export const companyDetailsId = 'company-details';
export const companyDetailsHref = '/support#' + companyDetailsId;
