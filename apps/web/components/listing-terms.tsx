import {
  isListingScenario,
  apartmentPrepayments,
  legacyPrepayments,
  isShortRentTime,
  listingSaleTypeRequired,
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
  formatVacantFrom,
  longRentDurationLabels,
  readLongRentDuration,
  shortRentTimeLabels,
  supportsGuestTerms,
} from '../lib/rental-facts';
import styles from './listing-checklist.module.css';
import termsStyles from './listing-terms.module.css';
import {
  Baby,
  Building2,
  CalendarDays,
  ReceiptText,
  UsersRound,
  Percent,
  ChevronDown,
  Cigarette,
  Minus,
  PawPrint,
  Plus,
  Ruler,
  Tag,
  WalletCards,
} from 'lucide-react';
import { useId, useState } from 'react';
import { ExtraCard, RequiredCard } from './listing-field-card';
import ListingMeasureInput from './listing-measure-input';
import { displayPartnerCommission } from '../lib/partner-commission';

export type ListingTerms = Record<string, string | number | boolean>;

// Keep partial input visible while typing. The shared validator rejects
// incomplete or impossible dates before saving a draft.
function vacancyInput(raw: string) {
  const copied = formatVacantFrom(raw.trim());
  if (copied) return copied;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw))
    return raw.split('-').reverse().join('.');
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)]
    .filter(Boolean)
    .join('.');
}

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
const halfHours = Array.from(
  { length: 48 },
  (_, index) =>
    String(Math.floor(index / 2)).padStart(2, '0') +
    (index % 2 ? ':30' : ':00'),
);

function timeOptions(current: unknown) {
  // Keep the exact minute on listings saved before the half-hour picker.
  return isShortRentTime(current) && !halfHours.includes(current)
    ? [...halfHours, current].sort()
    : halfHours;
}

export function ListingUnitPrice({
  area,
  price,
}: {
  area: unknown;
  price: number;
}) {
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
        Ставка за м² в месяц
        <ListingMeasureInput
          kind="price"
          unit="₽"
          aria-label="Ставка, ₽/м² в месяц"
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
  const quantity =
    name === 'minimumNights' ? 'количество ночей' : 'количество гостей';
  const count = Number(value);
  function update(next: number | '') {
    setRejected(false);
    setVisited(false);
    onChange(next);
  }

  return (
    <div>
      <label htmlFor={hintId + '-input'}>{label}</label>
      <div className={termsStyles.stepper}>
        <button
          type="button"
          aria-label={'Уменьшить ' + quantity}
          disabled={count <= 1}
          onClick={() => update(count - 1)}
        >
          <Minus size={18} aria-hidden="true" />
        </button>
        <input
          id={hintId + '-input'}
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
            update(raw === '' ? '' : Number(raw));
          }}
          onBlur={() => {
            setVisited(true);
            setRejected(false);
          }}
        />
        <button
          type="button"
          aria-label={'Увеличить ' + quantity}
          disabled={count >= max}
          onClick={() => update(count + 1)}
        >
          <Plus size={18} aria-hidden="true" />
        </button>
      </div>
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
  const saleTypeRequired = listingSaleTypeRequired(
    deal,
    category ?? 'apartment',
  );
  const chip =
    sapphire || deal !== 'sale' ? termsStyles.chip : styles.termChoice;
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
      <fieldset
        className={
          sapphire || deal !== 'sale' ? termsStyles.options : styles.choices
        }
      >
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

  function amountField(
    key: string,
    label: string,
    unit: '₽' | '%',
    min: number,
    max: number,
    accessibleName = label + ', ' + unit,
  ) {
    return (
      <>
        <label>
          {label}
          <ListingMeasureInput
            {...attributes(key)}
            kind="price"
            unit={unit}
            min={min}
            max={max}
            aria-label={accessibleName}
            value={String(terms[key] ?? '')}
            onValueChange={(raw) => {
              const amount = Number(raw);
              if (!raw || (min > 0 && amount === 0)) set(key, '');
              else if (Number.isFinite(amount)) set(key, amount);
            }}
          />
        </label>
        {hint(key)}
      </>
    );
  }

  const housingRent = visible('commissionPayer');
  const apartmentRent = category === 'apartment' && deal === 'long_rent';
  const rentalAgent =
    apartmentRent && ['agent', 'agency'].includes(sellerRole ?? '');
  const tenantOnly = apartmentRent && terms.commissionPayer !== 'owner';
  const payers = tenantOnly
    ? (['tenant'] as const)
    : (['owner', 'tenant'] as const);
  const selectedCommission =
    terms.commissionMode ??
    (terms.commissionFixed !== undefined
      ? 'fixed'
      : terms.commission === 0
        ? 'none'
        : terms.commission !== undefined || terms.commissionPayer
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
    if (mode === 'none') {
      delete next.commissionPayer;
      next.commission = 0;
    }
    if (percent !== undefined) next.commission = percent;
    onChange(next);
  }

  function changePayer(payer: 'owner' | 'tenant') {
    // Changing who pays must not clear an existing fixed or percentage amount.
    const next: ListingTerms = {
      ...terms,
      commissionPayer: payer,
      commissionMode: selectedCommission === 'fixed' ? 'fixed' : 'percent',
    };
    if (next.commission === 0) delete next.commission;
    onChange(next);
  }

  const agentCommission = (
    <>
      {housingRent ? (
        <fieldset className={termsStyles.options}>
          <legend>{tenantOnly ? 'Комиссия с арендатора' : 'Комиссия'}</legend>
          <div className={tenantOnly ? termsStyles.binary : termsStyles.triple}>
            <button
              type="button"
              className={chip}
              aria-pressed={selectedCommission === 'none'}
              onClick={() => changeCommission('none')}
            >
              Без комиссии
            </button>
            {payers.map((payer) => (
              <button
                key={payer}
                type="button"
                className={chip}
                name="commissionPayer"
                aria-pressed={
                  terms.commissionPayer === payer &&
                  selectedCommission !== 'none'
                }
                onClick={() => changePayer(payer)}
              >
                {payer === 'owner' ? 'Платит собственник' : 'Платит арендатор'}
              </button>
            ))}
          </div>
          {hint('commissionPayer')}
        </fieldset>
      ) : (
        <fieldset className={sapphire ? termsStyles.options : styles.choices}>
          <legend>
            {deal === 'sale'
              ? 'Комиссия агента для клиента'
              : 'Комиссия агента'}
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
                    selectedCommission === 'percent' &&
                    terms.commission === rate
                  }
                  onClick={() => changeCommission('percent', rate)}
                >
                  {rate}%
                </button>
              ))}
          </div>
        </fieldset>
      )}
      {selectedCommission === 'fixed' && (
        <div>
          {amountField('commissionFixed', 'Комиссия', '₽', 0.01, 999999999)}
          {housingRent && (
            <button
              type="button"
              className={chip}
              onClick={() => changeCommission('percent')}
            >
              Указать в процентах
            </button>
          )}
        </div>
      )}
      {selectedCommission === 'percent' && (
        <div className={termsStyles.commission}>
          {amountField(
            'commission',
            housingRent ? 'Размер комиссии' : 'Комиссия',
            '%',
            housingRent ? 0.01 : 0,
            100,
            'Комиссия, %',
          )}
          {housingRent && (
            <div
              className={termsStyles.triple}
              role="group"
              aria-label="Быстрый выбор комиссии"
            >
              {[30, 50, 100].map((rate) => (
                <button
                  type="button"
                  className={chip}
                  key={rate}
                  aria-pressed={terms.commission === rate}
                  onClick={() => changeCommission('percent', rate)}
                >
                  {rate}%
                </button>
              ))}
            </div>
          )}
          {price > 0 &&
            Number.isFinite(price) &&
            !issues.price &&
            typeof terms.commission === 'number' &&
            terms.commission >= 0 &&
            terms.commission <= 100 && (
              <small aria-live="polite">
                В рублях —{' '}
                {((price * terms.commission) / 100).toLocaleString('ru-RU', {
                  style: 'currency',
                  currency: 'RUB',
                  maximumFractionDigits: 2,
                  minimumFractionDigits: 0,
                })}
              </small>
            )}
        </div>
      )}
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
          <RequiredCard
            title="Условия продажи"
            icon={Tag}
            enabled={saleTypeRequired}
          >
            <label>
              Тип продажи
              <select
                {...attributes('saleType')}
                aria-required={saleTypeRequired}
                data-awaiting-choice={
                  (saleTypeRequired && !saleTypeOption(terms.saleType)) ||
                  undefined
                }
                value={saleTypeOption(terms.saleType)?.value ?? ''}
                onChange={(event) => set('saleType', event.target.value)}
              >
                <option value="">
                  {saleTypeRequired ? 'Выберите тип продажи' : 'Не указано'}
                </option>
                {saleTypeOptions.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {hint('saleType')}
          </RequiredCard>
        )}
        {houseOffer}
        <details open>
          <summary>
            {visible('ownershipPeriod')
              ? 'Собственники, жильцы и торг'
              : 'Возможность торга'}
          </summary>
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
          <label className="check-row">
            <input
              type="checkbox"
              checked={terms.negotiable === true}
              onChange={(event) => set('negotiable', event.target.checked)}
            />
            <span>Возможен торг</span>
          </label>
        </details>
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
                {terms.partnerCommissionType === 'percent'
                  ? amountField(
                      'partnerCommissionAmount',
                      'Доля от цены',
                      '%',
                      0.01,
                      100,
                    )
                  : amountField(
                      'partnerCommissionAmount',
                      'Сумма',
                      '₽',
                      0.01,
                      99_999_999_999_999,
                    )}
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
  const daily = deal === 'short_rent';
  const base = !issues.price && price > 0 && Number.isFinite(price) ? price : 0;
  const half = Math.round(base * 50) / 100;
  const depositPresets = [
    ['Без залога', 0],
    [
      daily ? '50% от суток' : '50% месяца',
      half > 0 && half <= 999999999 ? half : undefined,
    ],
    [
      daily ? 'За сутки' : 'За месяц',
      base > 0 && base <= 999999999 ? base : undefined,
    ],
  ] as const;

  const utilities =
    terms.utilitiesByMeter === true
      ? 'meter'
      : apartmentRent &&
          terms.utilitiesFullBill === true &&
          terms.utilitiesIncluded === false
        ? 'full'
        : typeof terms.utilitiesIncluded === 'boolean'
          ? String(terms.utilitiesIncluded)
          : '';
  function changeUtilities(value: string) {
    const next = { ...terms };
    delete next.utilitiesIncluded;
    delete next.utilitiesByMeter;
    delete next.utilitiesFullBill;
    if (value === 'meter') next.utilitiesByMeter = true;
    else if (value === 'full') {
      next.utilitiesIncluded = false;
      next.utilitiesFullBill = true;
    } else if (value !== '') next.utilitiesIncluded = value === 'true';
    onChange(next);
  }
  return (
    <>
      {sapphire && category === 'room' && deal === 'long_rent' && (
        <div className={termsStyles.roomRentTitle}>
          <WalletCards size={19} aria-hidden="true" />
          Условия аренды
        </div>
      )}
      {houseOffer}
      {visible('commercialLeaseType') && (
        <RequiredCard title="Условия аренды" icon={Building2}>
          <div className={termsStyles.commercial}>
            <div>
              <label>
                Вид аренды
                <select
                  {...attributes('commercialLeaseType')}
                  aria-required="true"
                  value={
                    readCommercialLeaseType(terms.commercialLeaseType) ?? ''
                  }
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
                {amountField(
                  'commercialExpenseAmount',
                  'Сумма расходов в месяц',
                  '₽',
                  0,
                  99_999_999_999_999,
                  'Сумма расходов, ₽ в месяц',
                )}
              </div>
            )}
          </div>
        </RequiredCard>
      )}
      {visible('minimumNights') && (
        <RequiredCard title="Ночи и гости" icon={UsersRound}>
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
                  <span className={termsStyles.clock}>
                    <select
                      {...attributes(key)}
                      value={String(terms[key] ?? '')}
                      onChange={(event) => set(key, event.currentTarget.value)}
                    >
                      <option value="">Не указано</option>
                      {timeOptions(terms[key]).map((time) => (
                        <option key={time} value={time}>
                          {time}
                        </option>
                      ))}
                    </select>
                    <ChevronDown aria-hidden="true" size={18} />
                  </span>
                </label>
                {hint(key)}
              </div>
            ))}
          </div>
        </RequiredCard>
      )}
      {apartmentRent && (
        <RequiredCard title="Коммунальные платежи" icon={ReceiptText}>
          <div
            className={termsStyles.bills}
            role="group"
            aria-label="Коммунальные платежи"
          >
            {(
              [
                ['true', 'Включены в стоимость'],
                ['meter', 'Арендатор платит по счётчикам'],
                ['full', 'Арендатор оплачивает всю квитанцию'],
                ...(utilities === 'false'
                  ? [['false', 'Отдельно · без уточнения'] as const]
                  : []),
              ] as const
            ).map(([value, label]) => (
              <button
                type="button"
                className={chip}
                key={value}
                {...attributes('utilitiesIncluded')}
                aria-pressed={utilities === value}
                onClick={() => changeUtilities(value)}
              >
                <span aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          {hint('utilitiesIncluded')}
        </RequiredCard>
      )}
      <ExtraCard
        enabled={apartmentRent}
        title="Правила проживания"
        icon={UsersRound}
        answers={[terms.childrenPolicy, terms.petsPolicy, terms.smokingPolicy]}
      >
        {category && visible('childrenPolicy') && (
          <div className={termsStyles.policies}>
            {Object.entries(guestPolicies).map(([key, label]) => (
              <div key={key}>{choices(key, label, ['Да', 'Нет'])}</div>
            ))}
          </div>
        )}
      </ExtraCard>
      <ExtraCard
        enabled={apartmentRent}
        title="Залог и предоплата"
        icon={WalletCards}
        answers={[terms.deposit, terms.prepayment]}
        error={!!(issues.deposit || issues.prepayment)}
      >
        <div className={termsStyles.deposit}>
          {amountField('deposit', 'Залог', '₽', 0, 999999999)}
          <div
            role="group"
            aria-label="Размер залога"
            className={termsStyles.triple}
          >
            {depositPresets.map(([label, amount]) => (
              <button
                key={label}
                type="button"
                className={chip}
                disabled={amount === undefined}
                aria-pressed={amount !== undefined && terms.deposit === amount}
                onClick={() => {
                  if (amount !== undefined)
                    set('deposit', terms.deposit === amount ? '' : amount);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {deal === 'long_rent' && (
          <>
            {apartmentRent ? (
              <fieldset className={termsStyles.options}>
                <legend>Предоплата, мес.</legend>
                <div className={termsStyles.months}>
                  {apartmentPrepayments.map((value, index) => (
                    <button
                      type="button"
                      key={value}
                      className={chip}
                      aria-label={value}
                      aria-pressed={terms.prepayment === value}
                      onClick={() =>
                        set(
                          'prepayment',
                          terms.prepayment === value ? '' : value,
                        )
                      }
                    >
                      {index === 3 ? '4+' : index + 1}
                    </button>
                  ))}
                </div>
                {typeof terms.prepayment === 'string' &&
                  !apartmentPrepayments.some(
                    (value) => value === terms.prepayment,
                  ) && (
                    <div>
                      <button
                        type="button"
                        className={chip}
                        aria-pressed="true"
                        onClick={() => set('prepayment', '')}
                      >
                        {terms.prepayment}
                      </button>
                    </div>
                  )}
              </fieldset>
            ) : (
              choices('prepayment', 'Предоплата', legacyPrepayments)
            )}
          </>
        )}
      </ExtraCard>
      {deal === 'long_rent' ? (
        <>
          <ExtraCard
            enabled={apartmentRent}
            title="Срок и заселение"
            icon={CalendarDays}
            answers={[terms.longRentDuration, terms.vacantFrom]}
            error={!!(issues.longRentDuration || issues.vacantFrom)}
          >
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
                  <option value="">
                    {apartmentRent
                      ? 'Надолго · уточнить по желанию'
                      : 'Не указан'}
                  </option>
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
            {apartmentRent && (
              <div>
                <label>
                  Дата освобождения
                  <input
                    {...attributes('vacantFrom')}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="Свободна сейчас"
                    aria-describedby={
                      hintId +
                      '-vacancy-format' +
                      (issues.vacantFrom ? ' ' + hintId + '-vacantFrom' : '')
                    }
                    value={vacancyInput(String(terms.vacantFrom ?? ''))}
                    onChange={(event) => {
                      const input = event.currentTarget;
                      const raw = input.value;
                      const formatted = vacancyInput(raw);
                      const cursor = input.selectionStart ?? raw.length;
                      const iso = formatted.split('.').reverse().join('-');
                      const next = formatVacantFrom(iso) ? iso : formatted;
                      set('vacantFrom', next);
                      if (cursor < raw.length) {
                        const position = vacancyInput(
                          raw.slice(0, cursor),
                        ).length;
                        requestAnimationFrame(() => {
                          if (
                            document.activeElement === input &&
                            input.value === formatted
                          )
                            input.setSelectionRange(position, position);
                        });
                      }
                    }}
                  />
                </label>
                {hint('vacantFrom')}
                <small id={hintId + '-vacancy-format'}>
                  Формат даты — дд.мм.гггг
                </small>
              </div>
            )}
          </ExtraCard>
          {!apartmentRent && (
            <>
              {housingRent ? (
                <RequiredCard title="Коммунальные платежи" icon={ReceiptText}>
                  <fieldset
                    className={termsStyles.options}
                    aria-label="Коммунальные платежи"
                  >
                    <div className={termsStyles.binary}>
                      {(['true', 'false'] as const).map((value) => (
                        <button
                          key={value}
                          name="utilitiesIncluded"
                          type="button"
                          className={chip}
                          aria-pressed={
                            utilities === value ||
                            (value === 'false' && utilities === 'meter')
                          }
                          aria-invalid={
                            issues.utilitiesIncluded ? true : undefined
                          }
                          aria-describedby={
                            attributes('utilitiesIncluded')['aria-describedby']
                          }
                          onClick={() => {
                            if (
                              (utilities === 'meter' || utilities === 'full') &&
                              value === 'false'
                            )
                              return;
                            changeUtilities(value);
                          }}
                        >
                          {value === 'true'
                            ? 'Включены в стоимость'
                            : 'Оплачиваются отдельно'}
                        </button>
                      ))}
                    </div>
                    {hint('utilitiesIncluded')}
                    {(utilities === 'meter' || utilities === 'false') && (
                      <label className="check-row">
                        <input
                          type="checkbox"
                          checked={utilities === 'meter'}
                          onChange={(event) =>
                            changeUtilities(
                              event.currentTarget.checked ? 'meter' : 'false',
                            )
                          }
                        />
                        По счётчикам
                      </label>
                    )}
                  </fieldset>
                </RequiredCard>
              ) : (
                <label>
                  Коммунальные платежи
                  <select
                    value={utilities}
                    onChange={(event) =>
                      changeUtilities(event.currentTarget.value)
                    }
                  >
                    <option value="">Не указано</option>
                    <option value="true">Включены</option>
                    <option value="false">Оплачиваются отдельно</option>
                    <option value="meter">Отдельно по счётчикам</option>
                  </select>
                </label>
              )}
            </>
          )}
          <ExtraCard
            enabled={apartmentRent}
            title={rentalAgent ? 'Комиссия и бонус' : 'Комиссия'}
            icon={Percent}
            error={
              !!(
                issues.commission ||
                issues.commissionFixed ||
                issues.commissionPayer ||
                issues.rentalPartnerBonusPercent
              )
            }
            answers={[
              terms.commissionFixed ??
                terms.commission ??
                (selectedCommission === 'none' ? 0 : undefined),
              ...(rentalAgent ? [terms.rentalPartnerBonusPercent] : []),
            ]}
          >
            {agentCommission}
            {rentalAgent && (
              <div className={termsStyles.commission}>
                {amountField(
                  'rentalPartnerBonusPercent',
                  'Бонус посреднику',
                  '%',
                  0,
                  100,
                )}
                <small>
                  Процент от месячной платы агенту, который найдёт арендатора. В
                  расходы арендатора не входит.
                </small>
              </div>
            )}
          </ExtraCard>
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
