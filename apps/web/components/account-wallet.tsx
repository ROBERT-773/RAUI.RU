'use client';

import {
  ArrowDownLeft,
  ArrowUpRight,
  Package,
  ReceiptText,
  Wallet as WalletIcon,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { api, ApiError } from '../lib/client';
import { searchCategories } from '../lib/labels';
import regionNames from '../content/region-catalog-names.json';
import s from './account-wallet.module.css';
import { AccountPromotionBalance } from './listing-promotion';

const kinds = {
  top_up: 'Пополнение',
  placement: 'Размещение',
  package: 'Покупка пакета',
  refund: 'Возврат',
};
const states = {
  pending: 'В обработке',
  posted: 'Проведена',
  failed: 'Не выполнена',
  cancelled: 'Отменена',
};
type Operation = {
  id: string;
  kind: keyof typeof kinds;
  state: keyof typeof states;
  amountMinor: string;
  createdAt: string;
};
type WalletPackage = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  priceMinor: string;
  region: string | null;
  propertyType: string | null;
  placementsTotal: number;
  placementsUsed: number;
  promotionsTotal: number;
  promotionsUsed: number;
};
type Wallet = {
  currency: 'RUB';
  balanceMinor: string;
  items: Operation[];
  nextCursor: string | null;
  packages: WalletPackage[];
};

const rubles = new Intl.NumberFormat('ru-RU');
function amount(minor: string) {
  if (!/^-?\d+$/.test(minor)) return 'Сумма недоступна';
  const value = BigInt(minor);
  const absolute = value < 0n ? -value : value;
  const cents = (absolute % 100n).toString().padStart(2, '0');
  return (
    (value < 0n ? '−' : '') +
    rubles.format(absolute / 100n) +
    ',' +
    cents +
    ' ₽'
  );
}
const calendar = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Europe/Moscow',
});
function WalletDate({ value }: { value: string }) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? (
    <time dateTime={value}>{calendar.format(timestamp)}</time>
  ) : (
    <span>Дата недоступна</span>
  );
}
function regionName(value: string) {
  return Object.hasOwn(regionNames, value)
    ? regionNames[value as keyof typeof regionNames].location
    : value;
}
function packagePeriod(pack: WalletPackage, asOf: number) {
  if (asOf < Date.parse(pack.startsAt)) return 'Срок ещё не начался';
  if (asOf >= Date.parse(pack.endsAt)) return 'Срок действия истёк';
  return 'Действует';
}

export default function AccountWallet() {
  const id = useId();
  const [request, setRequest] = useState<{ before: string | null }>({
    before: null,
  });
  const [wallet, setWallet] = useState<Wallet & { asOf: number }>();
  const [settled, setSettled] = useState<{
    request: typeof request;
    error?: string;
  }>();
  const loading = settled?.request !== request;
  const error = !loading && settled?.error;

  useEffect(() => {
    let active = true;
    const { before } = request;
    const path =
      'v1/account/wallet' +
      (before ? '?' + new URLSearchParams({ before }) : '');
    api<Wallet>(path)
      .then((page) => {
        if (!active) return;
        const asOf = Date.now();
        setWallet((previous) => {
          if (!before || !previous) return { ...page, asOf };
          const items = new Map(previous.items.map((item) => [item.id, item]));
          for (const item of page.items) items.set(item.id, item);
          return { ...page, items: [...items.values()], asOf };
        });
        setSettled({ request });
      })
      .catch((reason) => {
        if (!active) return;
        const locked =
          reason instanceof ApiError &&
          (reason.status === 401 || reason.status === 403);
        if (locked) setWallet(undefined);
        setSettled({
          request,
          error: locked
            ? 'Нет доступа к кошельку. Проверьте вход в аккаунт.'
            : before
              ? 'Не удалось загрузить следующие операции.'
              : 'Не удалось загрузить кошелёк.',
        });
      });
    return () => {
      active = false;
    };
  }, [request]);

  if (!wallet)
    return (
      <section className={s.card} aria-label="Кошелёк">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button type="button" onClick={() => setRequest({ before: null })}>
              Повторить
            </button>
          </>
        ) : (
          <div className={s.loading} role="status">
            <span aria-hidden="true" />
            Загружаем кошелёк…
          </div>
        )}
      </section>
    );

  return (
    <div className={s.wallet}>
      <div className={s.balances}>
        <section
          className={`${s.card} ${s.primaryBalance}`}
          aria-labelledby={id + '-balance'}
        >
          <div className={s.heading}>
            <WalletIcon size={20} aria-hidden="true" />
            <h2 id={id + '-balance'}>Баланс</h2>
          </div>
          <p className={s.balance}>{amount(wallet.balanceMinor)}</p>
          <div className={s.payment}>
            <button type="button" disabled aria-describedby={id + '-payment'}>
              Пополнить
            </button>
            <small id={id + '-payment'}>
              Приём платежей пока не подключён.
            </small>
          </div>
        </section>
        <AccountPromotionBalance className={`${s.card} ${s.bonus}`} />
      </div>

      <section className={s.card} aria-labelledby={id + '-history'}>
        <div className={s.heading}>
          <ReceiptText size={20} aria-hidden="true" />
          <h2 id={id + '-history'}>История операций</h2>
        </div>
        {wallet.items.length === 0 ? (
          <p className={s.empty}>Операций пока нет.</p>
        ) : (
          <ol className={s.list}>
            {wallet.items.map((item) => {
              const incoming = item.kind === 'top_up' || item.kind === 'refund';
              const Icon = incoming ? ArrowDownLeft : ArrowUpRight;
              return (
                <li key={item.id} className={s.operation}>
                  <span className={s.operationIcon} aria-hidden="true">
                    <Icon size={17} />
                  </span>
                  <div className={s.operationDescription}>
                    <strong>{kinds[item.kind]}</strong>
                    <WalletDate value={item.createdAt} />
                  </div>
                  <div className={s.operationAmount}>
                    <strong>{amount(item.amountMinor)}</strong>
                    <span className={s.badge} data-state={item.state}>
                      {states[item.state]}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {error && <p role="alert">{error}</p>}
        {wallet.nextCursor && (
          <button
            className={s.more}
            type="button"
            disabled={loading}
            onClick={() => setRequest({ before: wallet.nextCursor })}
          >
            {loading
              ? 'Загружаем…'
              : error
                ? 'Повторить загрузку'
                : 'Показать ещё операции'}
          </button>
        )}
      </section>

      <section className={s.card} aria-labelledby={id + '-packages'}>
        <div className={s.heading}>
          <Package size={20} aria-hidden="true" />
          <h2 id={id + '-packages'}>Мои пакеты</h2>
        </div>
        <p className={s.note}>Размещение объявлений бесплатно.</p>
        {wallet.packages.length === 0 ? (
          <p className={s.empty}>Купленных пакетов пока нет.</p>
        ) : (
          <ul className={s.list}>
            {wallet.packages.map((pack) => (
              <li key={pack.id} className={s.package}>
                <h3>{pack.title}</h3>
                <p>
                  <strong>{packagePeriod(pack, wallet.asOf)}</strong>
                  {' · '}
                  <WalletDate value={pack.startsAt} /> —{' '}
                  <WalletDate value={pack.endsAt} />
                </p>
                <dl className={s.terms}>
                  <div>
                    <dt>Цена за период</dt>
                    <dd>{amount(pack.priceMinor)}</dd>
                  </div>
                  {pack.placementsTotal > 0 && (
                    <div>
                      <dt>Остаток размещений</dt>
                      <dd>
                        {pack.placementsTotal - pack.placementsUsed} из{' '}
                        {pack.placementsTotal}
                      </dd>
                    </div>
                  )}
                  {pack.promotionsTotal > 0 && (
                    <div>
                      <dt>Остаток продвижений</dt>
                      <dd>
                        {pack.promotionsTotal - pack.promotionsUsed} из{' '}
                        {pack.promotionsTotal}
                      </dd>
                    </div>
                  )}
                  {pack.region && (
                    <div>
                      <dt>Регион</dt>
                      <dd>{regionName(pack.region)}</dd>
                    </div>
                  )}
                  {pack.propertyType && (
                    <div>
                      <dt>Тип недвижимости</dt>
                      <dd>
                        {searchCategories.find(
                          (category) => category.code === pack.propertyType,
                        )?.label ?? pack.propertyType}
                      </dd>
                    </div>
                  )}
                </dl>
                {pack.placementsTotal > 0 &&
                  pack.placementsUsed === pack.placementsTotal && (
                    <p>Размещения закончились.</p>
                  )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
