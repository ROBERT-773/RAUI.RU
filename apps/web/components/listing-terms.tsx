import {
  supportsCommercialLeaseType,
  supportsHouseOffer,
  supportsLongRentDuration,
} from '@raui/types/product';
import type { FieldIssues } from '../lib/listing-form-validation';
import {
  commercialLeaseTypeLabels,
  houseOfferFieldLabel,
  houseOfferLabels,
  readCommercialLeaseType,
  readHouseOffer,
  saleTypeOption,
  saleTypeOptions,
} from '../lib/labels';
import {
  longRentDurationLabels,
  prepaymentOptions,
  readLongRentDuration,
  supportsGuestTerms,
} from '../lib/rental-facts';
import styles from './listing-checklist.module.css';
import { useId } from 'react';
import { displayPartnerCommission } from '../lib/partner-commission';

export type ListingTerms = Record<string, string | number | boolean>;

const guestPolicies = {
  childrenPolicy: 'Можно с детьми',
  petsPolicy: 'Можно с животными',
  smokingPolicy: 'Можно курить',
};

export function defaultRentalGuestPolicies(
  deal: string,
  category?: string,
): ListingTerms {
  if (
    (deal !== 'long_rent' && deal !== 'short_rent') ||
    !category ||
    !supportsGuestTerms(category)
  )
    return {};
  return Object.fromEntries(
    Object.keys(guestPolicies).map((key) => [key, 'Нет']),
  );
}

export default function ListingTermsFields({
  deal,
  category,
  sellerRole,
  price = 0,
  terms,
  issues = {},
  onChange,
}: {
  deal: string;
  category?: string | undefined;
  sellerRole?: string | undefined;
  price?: number;
  terms: ListingTerms;
  issues?: FieldIssues;
  onChange: (terms: ListingTerms) => void;
}) {
  const hintId = useId();
  const dateErrorId = hintId + '-availableUntil';
  function attributes(key: string) {
    return {
      name: key,
      'aria-invalid': issues[key] ? (true as const) : undefined,
      'aria-describedby': issues[key] ? hintId + '-' + key : undefined,
    };
  }
  function hint(key: string) {
    return (
      issues[key] && (
        <small className={styles.help} id={hintId + '-' + key}>
          {issues[key]}
        </small>
      )
    );
  }
  const dateError =
    typeof terms.availableFrom === 'string' &&
    typeof terms.availableUntil === 'string' &&
    terms.availableFrom !== '' &&
    terms.availableUntil !== '' &&
    terms.availableUntil <= terms.availableFrom
      ? supportsGuestTerms(category)
        ? 'Выберите дату выезда позже даты заезда.'
        : 'Конец периода должен быть позже начала.'
      : '';
  const set = (key: string, value: string | number | boolean) => {
    const next = { ...terms };
    if (value === '') delete next[key];
    else next[key] = value;
    onChange(next);
  };
  const houseOffer = supportsHouseOffer(deal, category) && (
    <label>
      {houseOfferFieldLabel(deal)}
      <select
        {...attributes('houseOffer')}
        value={readHouseOffer(terms.houseOffer) ?? ''}
        onChange={(event) => set('houseOffer', event.currentTarget.value)}
      >
        <option value="">Не указано</option>
        {Object.entries(houseOfferLabels).map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );

  function choices(
    key: string,
    label: string,
    options: readonly string[],
    allowClear = true,
  ) {
    return (
      <fieldset className={styles.choices}>
        <legend>{label}</legend>
        <div>
          {options.map((option) => (
            <button
              key={option}
              type="button"
              className={styles.termChoice}
              aria-pressed={terms[key] === option}
              onClick={() => {
                if (terms[key] !== option) set(key, option);
                else if (allowClear) set(key, '');
              }}
            >
              {option}
            </button>
          ))}
        </div>
      </fieldset>
    );
  }

  const agentCommission = (
    <>
      <fieldset className={styles.choices}>
        <legend>
          {deal === 'sale' ? 'Комиссия агента для клиента' : 'Комиссия агента'}
        </legend>
        <div>
          {(['percent', 'fixed', 'none'] as const).map((mode) => {
            const selected =
              terms.commissionMode ??
              (terms.commissionFixed !== undefined
                ? 'fixed'
                : terms.commission === 0
                  ? 'none'
                  : terms.commission !== undefined
                    ? 'percent'
                    : '');
            return (
              <button
                type="button"
                key={mode}
                className={styles.termChoice}
                aria-pressed={selected === mode}
                onClick={() => {
                  if (selected === mode) return;
                  const next = {
                    ...terms,
                    commissionMode: mode,
                  } as ListingTerms;
                  delete next.commission;
                  delete next.commissionFixed;
                  if (mode === 'none') next.commission = 0;
                  onChange(next);
                }}
              >
                {
                  {
                    percent: 'Процент',
                    fixed: 'Фиксированная',
                    none: 'Без комиссии',
                  }[mode]
                }
              </button>
            );
          })}
        </div>
      </fieldset>
      {terms.commissionMode === 'fixed' ||
      terms.commissionFixed !== undefined ? (
        <label>
          Комиссия, ₽
          <input
            {...attributes('commissionFixed')}
            aria-label="Комиссия, ₽"
            type="number"
            min="0.01"
            step="0.01"
            max="999999999"
            value={String(terms.commissionFixed ?? '')}
            onChange={(e) =>
              set(
                'commissionFixed',
                e.target.value === '' ? '' : e.target.valueAsNumber,
              )
            }
          />
          {hint('commissionFixed')}
        </label>
      ) : (
        terms.commissionMode !== 'none' &&
        (terms.commissionMode === 'percent' ||
          (terms.commission !== undefined && terms.commission !== 0)) && (
          <label>
            Комиссия, %
            <input
              {...attributes('commission')}
              aria-label="Комиссия, %"
              type="number"
              min="0"
              step="0.01"
              max="100"
              value={String(terms.commission ?? '')}
              onChange={(e) =>
                set(
                  'commission',
                  e.target.value === '' ? '' : e.target.valueAsNumber,
                )
              }
            />
            {hint('commission')}
            {price > 0 &&
              Number.isFinite(price) &&
              typeof terms.commission === 'number' &&
              terms.commission >= 0 &&
              terms.commission <= 100 && (
                <small>
                  В рублях —{' '}
                  {((price * terms.commission) / 100).toLocaleString('ru-RU', {
                    style: 'currency',
                    currency: 'RUB',
                    maximumFractionDigits: 2,
                    minimumFractionDigits: 0,
                  })}
                </small>
              )}
          </label>
        )
      )}{' '}
    </>
  );
  if (deal === 'sale') {
    return (
      <>
        <label>
          Тип продажи
          <select
            name="saleType"
            value={saleTypeOption(terms.saleType)?.value ?? ''}
            onChange={(event) => set('saleType', event.target.value)}
          >
            <option value="">Не указан</option>
            {saleTypeOptions.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {choices('ownershipPeriod', 'Срок владения', [
          'Менее 3 лет',
          'От 3 до 5 лет',
          'Более 5 лет',
        ])}
        {choices('ownerCount', 'Собственников', ['1', '2', '3+'])}
        <label className="check-row">
          <input
            type="checkbox"
            checked={terms.minorOwners === true}
            onChange={(event) => set('minorOwners', event.target.checked)}
          />
          Есть несовершеннолетние собственники
        </label>
        {[
          'apartment',
          'room',
          'house',
          'townhouse',
          'secondary',
          'new_build',
        ].includes(category ?? '') &&
          choices('registeredResidents', 'Зарегистрировано жильцов', [
            '0',
            '1',
            '2',
            '3+',
          ])}
        {houseOffer}
        <label className="check-row">
          <input
            type="checkbox"
            checked={terms.negotiable === true}
            onChange={(event) => set('negotiable', event.target.checked)}
          />
          <span>Возможен торг</span>
        </label>
        {['agent', 'agency'].includes(sellerRole ?? '') && (
          <div>
            {agentCommission}
            <label>
              Вознаграждение риелтору-партнёру
              <select
                value={String(terms.partnerCommissionType ?? 'none')}
                aria-describedby={hintId + '-partner'}
                onChange={(event) => {
                  const next = { ...terms };
                  delete next.partnerCommissionAmount;
                  if (event.target.value === 'none')
                    delete next.partnerCommissionType;
                  else next.partnerCommissionType = event.target.value;
                  onChange(next);
                }}
              >
                <option value="none">Без комиссии</option>
                <option value="percent">Процент от цены объекта</option>
                <option value="fixed">Фиксированная сумма</option>
              </select>
            </label>
            <small id={hintId + '-partner'}>
              Вознаграждение агенту, который приведёт покупателя на сделку.
            </small>
            {(terms.partnerCommissionType === 'percent' ||
              terms.partnerCommissionType === 'fixed') && (
              <>
                <label>
                  {terms.partnerCommissionType === 'percent'
                    ? 'Доля от цены, %'
                    : 'Сумма, ₽'}
                  <input
                    {...attributes('partnerCommissionAmount')}
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={
                      terms.partnerCommissionType === 'percent'
                        ? 100
                        : 99_999_999_999_999
                    }
                    value={String(terms.partnerCommissionAmount ?? '')}
                    onChange={(event) =>
                      set(
                        'partnerCommissionAmount',
                        event.target.value === ''
                          ? ''
                          : event.target.valueAsNumber,
                      )
                    }
                  />
                </label>
                {hint('partnerCommissionAmount')}
                <output>
                  {displayPartnerCommission(
                    terms.partnerCommissionType,
                    terms.partnerCommissionAmount,
                    price,
                  )}
                </output>
              </>
            )}
          </div>
        )}
      </>
    );
  }
  return (
    <>
      {houseOffer}
      {supportsCommercialLeaseType(deal, category) && (
        <label>
          Вид аренды
          <select
            {...attributes('commercialLeaseType')}
            value={readCommercialLeaseType(terms.commercialLeaseType) ?? ''}
            onChange={(event) =>
              set('commercialLeaseType', event.currentTarget.value)
            }
          >
            <option value="">Не указан</option>
            {Object.entries(commercialLeaseTypeLabels).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      {category && supportsGuestTerms(category) && (
        <div className={styles.guestPolicies}>
          {Object.entries(guestPolicies).map(([key, label]) => (
            <div key={key}>{choices(key, label, ['Да', 'Нет'], false)}</div>
          ))}
        </div>
      )}
      <div>
        <label>
          Залог, ₽
          <input
            {...attributes('deposit')}
            type="number"
            step="0.01"
            min={0}
            max={999999999}
            value={String(terms.deposit ?? '')}
            onChange={(event) =>
              set(
                'deposit',
                event.target.value === '' ? '' : event.target.valueAsNumber,
              )
            }
          />
        </label>
        {hint('deposit')}
      </div>
      {deal === 'long_rent' ? (
        <>
          {supportsLongRentDuration(category) && (
            <label>
              Срок аренды
              <select
                {...attributes('longRentDuration')}
                value={readLongRentDuration(terms.longRentDuration) ?? ''}
                onChange={(event) =>
                  set('longRentDuration', event.currentTarget.value)
                }
              >
                <option value="">Не указан</option>
                {Object.entries(longRentDurationLabels).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </label>
          )}
          {choices('prepayment', 'Предоплата', prepaymentOptions)}
          {agentCommission}
          <label>
            Коммунальные платежи
            <select
              value={
                terms.utilitiesByMeter === true
                  ? 'meter'
                  : typeof terms.utilitiesIncluded === 'boolean'
                    ? String(terms.utilitiesIncluded)
                    : ''
              }
              onChange={(event) => {
                const value = event.target.value;
                const next = { ...terms };
                delete next.utilitiesIncluded;
                delete next.utilitiesByMeter;
                if (value === 'meter') next.utilitiesByMeter = true;
                else if (value !== '')
                  next.utilitiesIncluded = value === 'true';
                onChange(next);
              }}
            >
              <option value="">Не указано</option>
              <option value="true">Включены</option>
              <option value="false">Оплачиваются отдельно</option>
              <option value="meter">Отдельно по счётчикам</option>
            </select>
          </label>
        </>
      ) : (
        <>
          {supportsGuestTerms(category) && (
            <>
              <div>
                <label>
                  Минимум ночей
                  <input
                    {...attributes('minimumNights')}
                    type="number"
                    min={1}
                    max={365}
                    value={String(terms.minimumNights ?? '')}
                    onChange={(event) =>
                      set(
                        'minimumNights',
                        event.target.value === ''
                          ? ''
                          : event.target.valueAsNumber,
                      )
                    }
                  />
                </label>
                {hint('minimumNights')}
              </div>
              <div>
                <label>
                  Максимум гостей
                  <input
                    {...attributes('guestCapacity')}
                    type="number"
                    min={1}
                    max={9999}
                    step={1}
                    value={String(terms.guestCapacity ?? '')}
                    onChange={(event) =>
                      set(
                        'guestCapacity',
                        event.target.value === ''
                          ? ''
                          : event.target.valueAsNumber,
                      )
                    }
                  />
                </label>
                {hint('guestCapacity')}
              </div>
            </>
          )}
          <div>
            <label>
              Доступно с
              <input
                {...attributes('availableFrom')}
                type="date"
                required={Boolean(terms.availableUntil)}
                value={String(terms.availableFrom ?? '')}
                onChange={(event) => set('availableFrom', event.target.value)}
              />
            </label>
            {hint('availableFrom')}
          </div>
          <label>
            {supportsGuestTerms(category)
              ? 'Доступно до (дата выезда)'
              : 'Доступно до'}
            <input
              {...attributes('availableUntil')}
              type="date"
              required={Boolean(terms.availableFrom)}
              aria-invalid={
                dateError || issues.availableUntil ? true : undefined
              }
              aria-describedby={
                dateError || issues.availableUntil ? dateErrorId : undefined
              }
              ref={(input) => {
                input?.setCustomValidity(dateError);
              }}
              value={String(terms.availableUntil ?? '')}
              onChange={(event) => set('availableUntil', event.target.value)}
            />
          </label>
          {(dateError || issues.availableUntil) && (
            <p className={styles.help} id={dateErrorId}>
              {dateError || issues.availableUntil}
            </p>
          )}
        </>
      )}
    </>
  );
}
