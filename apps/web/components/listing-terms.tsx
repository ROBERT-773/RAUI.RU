import {
  isListingScenario,
  listingTermsIssues,
  listingTermVisible,
  shortRentTimeKeys,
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
  commercialExpensesLabels,
  commercialRate,
  commercialVatLabels,
  longRentDurationLabels,
  prepaymentOptions,
  readLongRentDuration,
  shortRentTimeLabels,
  supportsGuestTerms,
} from '../lib/rental-facts';
import styles from './listing-checklist.module.css';
import termsStyles from './listing-terms.module.css';
import { Baby, Cigarette, Minus, PawPrint, Plus, Ruler } from 'lucide-react';
import { useId, useState } from 'react';
import ListingMeasureInput from './listing-measure-input';
import { displayPartnerCommission } from '../lib/partner-commission';

export type ListingTerms = Record<string, string | number | boolean>;

const guestPolicies = {
  childrenPolicy: 'Можно с детьми',
  petsPolicy: 'Можно с животными',
  smokingPolicy: 'Можно курить',
};
const guestIcons = {
  childrenPolicy: Baby,
  petsPolicy: PawPrint,
  smokingPolicy: Cigarette,
};
const owners = ['', '1', '2', '3+'];
const rubles = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

function ListingUnitPrice({ area, price }: { area: unknown; price: number }) {
  const metres =
    typeof area === 'number' || typeof area === 'string'
      ? Number(String(area).replace(',', '.'))
      : NaN;
  const rate = price / metres;
  if (!(metres > 0) || !(rate > 0) || !Number.isFinite(rate)) return null;
  return (
    <div className={termsStyles.unitPrice} aria-live="polite">
      <Ruler size={16} aria-hidden="true" />
      {rate < 1 ? 'Менее 1' : rubles.format(rate)} ₽/м²
    </div>
  );
}

function firstDeparture(from: unknown, nights: unknown) {
  if (typeof from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(from)) return;
  const day = new Date(from + 'T00:00:00Z');
  if (!Number.isFinite(day.getTime())) return;
  const count = Number(nights);
  const stay =
    Number.isInteger(count) && count >= 1 && count <= 365 ? count : 1;
  day.setUTCDate(day.getUTCDate() + stay);
  return day.toISOString().slice(0, 10);
}

// Keep only the total rent in the draft. Recalculate the rate when the area or
// total changes, while preserving the operator's decimal input as they type.
function CommercialRate({
  price,
  area,
  onPriceChange,
  hintId,
}: {
  price: number;
  area: unknown;
  onPriceChange: ((value: string) => void) | undefined;
  hintId: string;
}) {
  const [editing, setEditing] = useState<{
    raw: string;
    total: number;
    metres: number;
  }>();
  const metres = Number(String(area).replace(',', '.'));
  const valid = metres > 0 && Number.isFinite(metres);
  const rate = commercialRate(price, area);
  return (
    <div>
      <label>
        Ставка, ₽/м² в месяц
        <ListingMeasureInput
          kind="price"
          name="commercialRatePerMetre"
          aria-describedby={hintId}
          disabled={!onPriceChange || !valid}
          value={
            editing && editing.total === price && editing.metres === metres
              ? editing.raw
              : String(rate ?? '')
          }
          onBlur={() => setEditing(undefined)}
          onValueChange={(raw) => {
            if (!valid || !onPriceChange || !/^\d*(?:\.\d{0,2})?$/.test(raw))
              return;
            const total = Math.round(Number(raw || 0) * metres * 100) / 100;
            if (!Number.isFinite(total) || total > 99_999_999_999_999) return;
            setEditing({ raw, total, metres });
            onPriceChange(raw ? String(total) : '');
          }}
        />
      </label>
      <small id={hintId}>
        {valid
          ? 'Измените ставку, чтобы пересчитать цену за месяц.'
          : 'Укажите площадь для расчёта ставки.'}
      </small>
    </div>
  );
}

function StayCount({
  name,
  label,
  max,
  value,
  issue,
  onChange,
}: {
  name: string;
  label: string;
  max: number;
  value: string;
  issue: string | undefined;
  onChange: (value: number | '') => void;
}) {
  const hintId = useId();
  const [rejected, setRejected] = useState(false);
  const [visited, setVisited] = useState(false);
  const range = 'Введите целое число от 1 до ' + max + '.';
  const warning = rejected ? range : issue || (visited && !value ? range : '');

  return (
    <div>
      <label>
        {label}
        <input
          name={name}
          type="text"
          inputMode="numeric"
          pattern="[1-9][0-9]*"
          aria-required="true"
          aria-invalid={warning ? true : undefined}
          aria-describedby={warning ? hintId : undefined}
          value={value}
          onChange={(event) => {
            const raw = event.currentTarget.value;
            // Reject the whole edit: a pasted "1.5" must never become 15.
            if (
              raw !== '' &&
              (!/^[1-9][0-9]*$/.test(raw) || Number(raw) > max)
            ) {
              setRejected(true);
              return;
            }
            setRejected(false);
            setVisited(false);
            onChange(raw === '' ? '' : Number(raw));
          }}
          onBlur={() => {
            setVisited(true);
            setRejected(false);
          }}
        />
      </label>
      {warning && (
        <small id={hintId} role="status" className={termsStyles.stayWarning}>
          {warning}
        </small>
      )}
    </div>
  );
}

export default function ListingTermsFields({
  deal,
  category,
  sellerRole,
  price = 0,
  sapphire = false,
  area,
  roomArea,
  onPriceChange,
  terms,
  issues = {},
  onChange,
}: {
  deal: string;
  category?: string | undefined;
  sellerRole?: string | undefined;
  price?: number;
  sapphire?: boolean;
  area?: unknown;
  roomArea?: unknown;
  onPriceChange?: ((value: string) => void) | undefined;
  terms: ListingTerms;
  issues?: FieldIssues;
  onChange: (terms: ListingTerms) => void;
}) {
  const hintId = useId();
  if (!isListingScenario(deal, category ?? 'apartment')) return null;
  const visible = (key: string) =>
    listingTermVisible(deal, category ?? 'apartment', key);
  const chip = sapphire ? termsStyles.chip : styles.termChoice;
  const ownerIndex = Math.max(
    0,
    owners.indexOf(String(terms.ownerCount ?? '')),
  );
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
      : (listingTermsIssues(deal, category ?? 'apartment', terms, false)
          .availableUntil ?? '');
  const set = (key: string, value: string | number | boolean) => {
    const next = { ...terms };
    if (value === '') delete next[key];
    else next[key] = value;
    if (key === 'commercialExpenses' && value !== 'separate')
      delete next.commercialExpenseAmount;
    onChange(next);
  };
  const houseOffer = visible('houseOffer') && (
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

  function choices(key: string, label: string, options: readonly string[]) {
    const Icon =
      sapphire && Object.hasOwn(guestIcons, key)
        ? guestIcons[key as keyof typeof guestIcons]
        : undefined;
    return (
      <fieldset className={sapphire ? termsStyles.options : styles.choices}>
        <legend>
          {Icon && <Icon aria-hidden="true" size={17} />}
          {label}
        </legend>
        <div>
          {options.map((option) => (
            <button
              key={option}
              type="button"
              className={chip}
              aria-pressed={terms[key] === option}
              onClick={() => set(key, terms[key] === option ? '' : option)}
            >
              {option}
            </button>
          ))}
        </div>
      </fieldset>
    );
  }

  const selectedCommission =
    terms.commissionMode ??
    (terms.commissionFixed !== undefined
      ? 'fixed'
      : terms.commission === 0
        ? 'none'
        : terms.commission !== undefined
          ? 'percent'
          : '');

  function changeCommission(
    mode: 'percent' | 'fixed' | 'none',
    percent?: number,
  ) {
    if (mode === selectedCommission && percent === undefined) return;
    const next: ListingTerms = { ...terms, commissionMode: mode };
    delete next.commission;
    delete next.commissionFixed;
    if (mode === 'none') next.commission = 0;
    if (percent !== undefined) next.commission = percent;
    onChange(next);
  }

  const agentCommission = (
    <>
      <fieldset className={sapphire ? termsStyles.options : styles.choices}>
        <legend>
          {deal === 'sale' ? 'Комиссия агента для клиента' : 'Комиссия агента'}
        </legend>
        <div>
          {(['percent', 'fixed', 'none'] as const).map((mode) => (
            <button
              type="button"
              key={mode}
              className={chip}
              aria-pressed={selectedCommission === mode}
              onClick={() => changeCommission(mode)}
            >
              {
                {
                  percent: 'Процент',
                  fixed: 'Фиксированная',
                  none: 'Без комиссии',
                }[mode]
              }
            </button>
          ))}
          {sapphire &&
            deal === 'long_rent' &&
            [50, 100].map((rate) => (
              <button
                type="button"
                className={chip}
                key={rate}
                aria-pressed={
                  selectedCommission === 'percent' && terms.commission === rate
                }
                onClick={() => changeCommission('percent', rate)}
              >
                {rate}%
              </button>
            ))}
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
        {!issues.price && (
          <ListingUnitPrice
            price={price}
            area={category === 'room' ? roomArea : area}
          />
        )}
        {visible('saleType') && (
          <div>
            <label>
              Тип продажи
              <select
                {...attributes('saleType')}
                aria-required="true"
                data-awaiting-choice={
                  !saleTypeOption(terms.saleType) || undefined
                }
                value={saleTypeOption(terms.saleType)?.value ?? ''}
                onChange={(event) => set('saleType', event.target.value)}
              >
                <option value="">Выберите тип продажи</option>
                {saleTypeOptions.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {hint('saleType')}
          </div>
        )}
        {visible('ownershipPeriod') &&
          choices('ownershipPeriod', 'Срок владения', [
            'Менее 3 лет',
            'От 3 до 5 лет',
            'Более 5 лет',
          ])}
        {visible('ownerCount') &&
          (sapphire ? (
            <div
              className={termsStyles.owners}
              role="group"
              aria-label="Собственников"
            >
              Собственников
              <div>
                <button
                  type="button"
                  aria-label="Уменьшить количество собственников"
                  disabled={ownerIndex === 0}
                  onClick={() => set('ownerCount', owners[ownerIndex - 1]!)}
                >
                  <Minus size={20} aria-hidden="true" />
                </button>
                <output
                  aria-label="Количество собственников"
                  data-empty={!owners[ownerIndex] || undefined}
                >
                  {owners[ownerIndex] || 'Не указано'}
                </output>
                <button
                  type="button"
                  aria-label="Увеличить количество собственников"
                  disabled={ownerIndex === owners.length - 1}
                  onClick={() => set('ownerCount', owners[ownerIndex + 1]!)}
                >
                  <Plus size={20} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            choices('ownerCount', 'Собственников', ['1', '2', '3+'])
          ))}
        {visible('minorOwners') && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={terms.minorOwners === true}
              onChange={(event) => set('minorOwners', event.target.checked)}
            />
            Есть несовершеннолетние собственники
          </label>
        )}
        {visible('registeredResidents') &&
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
  const depositPresets: [string, number][] = [['Без залога', 0]];
  if (sapphire && price > 0 && price <= 999999999 && !issues.price) {
    if (deal === 'long_rent' && price >= 0.02)
      depositPresets.push(['½ месяца', Math.round(price * 50) / 100]);
    depositPresets.push([
      deal === 'long_rent' ? 'За месяц' : 'За сутки',
      price,
    ]);
  }
  return (
    <>
      {houseOffer}
      {visible('commercialLeaseType') && (
        <div className={termsStyles.commercial}>
          <div>
            <label>
              Вид аренды
              <select
                {...attributes('commercialLeaseType')}
                aria-required="true"
                value={readCommercialLeaseType(terms.commercialLeaseType) ?? ''}
                onChange={(event) =>
                  set('commercialLeaseType', event.currentTarget.value)
                }
              >
                <option value="">Выберите вид аренды</option>
                {Object.entries(commercialLeaseTypeLabels).map(
                  ([value, name]) => (
                    <option key={value} value={value}>
                      {name}
                    </option>
                  ),
                )}
              </select>
            </label>
            {hint('commercialLeaseType')}
          </div>
          <CommercialRate
            price={price}
            area={area}
            onPriceChange={onPriceChange}
            hintId={hintId + '-rate'}
          />
          <div>
            <label>
              НДС
              <select
                {...attributes('commercialVat')}
                value={String(terms.commercialVat ?? '')}
                onChange={(event) =>
                  set('commercialVat', event.currentTarget.value)
                }
              >
                <option value="">Не указан</option>
                {Object.entries(commercialVatLabels).map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {hint('commercialVat')}
          </div>
          <div>
            <label>
              Эксплуатационные расходы
              <select
                {...attributes('commercialExpenses')}
                value={String(terms.commercialExpenses ?? '')}
                onChange={(event) =>
                  set('commercialExpenses', event.currentTarget.value)
                }
              >
                <option value="">Не указаны</option>
                {Object.entries(commercialExpensesLabels).map(
                  ([value, name]) => (
                    <option key={value} value={value}>
                      {name}
                    </option>
                  ),
                )}
              </select>
            </label>
            {hint('commercialExpenses')}
          </div>
          {terms.commercialExpenses === 'separate' && (
            <div>
              <label>
                Сумма расходов, ₽ в месяц
                <input
                  {...attributes('commercialExpenseAmount')}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="99999999999999"
                  step="0.01"
                  value={String(terms.commercialExpenseAmount ?? '')}
                  onChange={(event) =>
                    set(
                      'commercialExpenseAmount',
                      event.target.value === ''
                        ? ''
                        : event.target.valueAsNumber,
                    )
                  }
                />
              </label>
              {hint('commercialExpenseAmount')}
            </div>
          )}
        </div>
      )}
      {visible('minimumNights') && (
        <div className={termsStyles.stay}>
          {(
            [
              ['minimumNights', 'Минимум ночей', 365],
              ['guestCapacity', 'Максимум гостей', 9999],
            ] as const
          ).map(([key, label, max]) => (
            <StayCount
              key={key}
              name={key}
              label={label}
              max={max}
              value={String(terms[key] ?? '')}
              issue={issues[key]}
              onChange={(value) => set(key, value)}
            />
          ))}
          {shortRentTimeKeys.filter(visible).map((key) => (
            <div key={key}>
              <label>
                {shortRentTimeLabels[key]}
                <input
                  {...attributes(key)}
                  type="time"
                  step={60}
                  value={String(terms[key] ?? '')}
                  onChange={(event) => set(key, event.currentTarget.value)}
                />
              </label>
              {hint(key)}
            </div>
          ))}
        </div>
      )}
      {category && visible('childrenPolicy') && (
        <div className={sapphire ? termsStyles.policies : styles.guestPolicies}>
          {Object.entries(guestPolicies).map(([key, label]) => (
            <div key={key}>{choices(key, label, ['Да', 'Нет'])}</div>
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
        {sapphire && (
          <div
            role="group"
            aria-label="Размер залога"
            className={termsStyles.presets}
          >
            {depositPresets.map(([label, amount]) => (
              <button
                key={label}
                type="button"
                className={chip}
                aria-pressed={terms.deposit === amount}
                onClick={() =>
                  set('deposit', terms.deposit === amount ? '' : amount)
                }
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {deal === 'long_rent' ? (
        <>
          {category && visible('longRentDuration') && (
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
        <div className={termsStyles.calendar}>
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
          <div>
            <label>
              {supportsGuestTerms(category)
                ? 'Доступно до (дата выезда)'
                : 'Доступно до'}
              <input
                {...attributes('availableUntil')}
                type="date"
                min={firstDeparture(terms.availableFrom, terms.minimumNights)}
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
          </div>
        </div>
      )}
    </>
  );
}
