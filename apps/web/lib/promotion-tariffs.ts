export const promotionTariffsPath = '/support/promotion';

export type PromotionKind = 'highlight' | 'bump' | 'showcase';
export type PromotionOffer = {
  kind: PromotionKind;
  cost: number;
  durationHours?: number;
  cooldownHours?: number;
};

const number = new Intl.NumberFormat('ru-RU');
const plural = new Intl.PluralRules('ru-RU');

export function formatBonusCredits(amount: number) {
  const form = plural.select(amount);
  return `${number.format(amount)} ${form === 'one' ? 'бонус' : form === 'few' ? 'бонуса' : 'бонусов'}`;
}

export function offerName(kind: PromotionKind) {
  return kind === 'highlight'
    ? 'Выделить'
    : kind === 'bump'
      ? 'Поднять'
      : 'Витрина на главной';
}

export function offerDescription(offer: PromotionOffer) {
  if (offer.kind === 'bump')
    return (
      'Разово поднимет объявление в выдаче «Сначала новые».' +
      (offer.cooldownHours ? ` Повтор через ${offer.cooldownHours} ч.` : '')
    );
  const hours = offer.durationHours;
  const days = hours && hours / 24;
  const period =
    days && Number.isInteger(days)
      ? `${days} ${plural.select(days) === 'one' ? 'день' : plural.select(days) === 'few' ? 'дня' : 'дней'}.`
      : hours
        ? `${hours} ч.`
        : '';
  if (offer.kind === 'showcase')
    return `Крупная карточка на главной региона${period ? ` на ${period}` : '.'} Нужно опубликованное объявление с фото и свободное место.`;
  return `Отметка и выделение карточки в поиске${period ? ` на ${period}` : '.'} Место в выдаче сохраняется.`;
}
