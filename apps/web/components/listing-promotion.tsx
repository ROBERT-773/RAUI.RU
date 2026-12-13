'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { ApiError, api } from '../lib/client';
import {
  formatBonusCredits,
  offerDescription,
  offerName,
  promotionTariffsPath,
  type PromotionKind,
  type PromotionOffer,
} from '../lib/promotion-tariffs';
import styles from './listing-promotion.module.css';

export { formatBonusCredits } from '../lib/promotion-tariffs';
type Activation = {
  listingId: string;
  kind: PromotionKind;
  startedAt: string;
  endsAt: string;
};
type Credits = {
  balance: number;
  offers: PromotionOffer[];
  recent: Activation[];
};
type Listing = { id: string; title: string };
export type ListingPromotionControls = {
  balance: number;
  open: (listing: Listing, initialKind?: PromotionKind) => void;
  hasBump?: boolean;
  activePlacements: (
    listingId: string,
  ) => { kind: 'highlight' | 'showcase'; until: string }[];
  notice: string;
};

const creditsPath = 'v1/account/promotion-credits';
const calendar = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Moscow',
});

export function formatPromotionDate(value: string) {
  return calendar.format(new Date(value));
}

function latestActivation(
  recent: Activation[],
  listingId: string,
  kind: PromotionKind,
) {
  return recent.reduce<Activation | undefined>((latest, item) => {
    if (item.listingId !== listingId || item.kind !== kind) return latest;
    return !latest || Date.parse(item.startedAt) > Date.parse(latest.startedAt)
      ? item
      : latest;
  }, undefined);
}

function nextActivation(offer: PromotionOffer, latest?: Activation) {
  if (!latest) return 0;
  return offer.kind === 'bump'
    ? Date.parse(latest.startedAt) + (offer.cooldownHours ?? 0) * 3_600_000
    : Date.parse(latest.endsAt);
}

function usePromotionCredits(enabled: boolean) {
  const [credits, setCredits] = useState<Credits>();
  const request = useRef(0);

  const invalidate = useCallback(() => {
    request.current++;
  }, []);
  const read = useCallback(async () => {
    const revision = ++request.current;
    try {
      const data = await api<Credits>(creditsPath);
      if (request.current === revision) return data;
    } catch {
      // Older runtimes and accounts outside the pilot have no promotion controls.
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void read().then((data) => {
      if (data) setCredits(data);
    });
    return invalidate;
  }, [enabled, invalidate, read]);
  return { credits, setCredits, request, read };
}

export function AccountPromotionBalance({
  className = 'panel',
}: { className?: string } = {}) {
  const { credits } = usePromotionCredits(true);
  if (!credits?.offers?.length) return null;
  return (
    <section className={className} aria-label="Бонусы за продвижение">
      <h2>Бонусы за продвижение</h2>
      <p>{formatBonusCredits(credits.balance)}</p>
      <p>
        <Link href="/account/listings">Перейти к моим объявлениям</Link>
      </p>
      <Link href={promotionTariffsPath}>Тарифы и подсказки</Link>
    </section>
  );
}

export function useListingPromotions(enabled: boolean, signIn: () => void) {
  const { credits, setCredits, request, read } = usePromotionCredits(enabled);
  const [selected, setSelected] = useState<{
    listing: Listing;
    initialKind?: PromotionKind | undefined;
  }>();
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(Date.now);
  const attempts = useRef(new Map<string, string>());

  useEffect(() => {
    if (!enabled || !credits?.offers?.length) return;
    const deadlines = credits.recent.flatMap((item) => {
      const offer = credits.offers.find(({ kind }) => kind === item.kind);
      return offer ? [nextActivation(offer, item)] : [];
    });
    const next = Math.min(...deadlines.filter((deadline) => deadline > now));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.min(2_000_000_000, Math.max(0, next - Date.now())),
    );
    return () => window.clearTimeout(timer);
  }, [credits, enabled, now]);

  async function activate(listing: Listing, kind: PromotionKind) {
    const attempt = `${listing.id}:${kind}`;
    const idempotencyKey = attempts.current.get(attempt) ?? crypto.randomUUID();
    attempts.current.set(attempt, idempotencyKey);
    const revision = request.current;
    try {
      const { balance, ...activation } = await api<
        Activation & { balance: number }
      >(
        creditsPath + '/activate',
        'POST',
        { listingId: listing.id, kind },
        { idempotencyKey, requireSession: true },
      );
      if (revision !== request.current) return;
      attempts.current.delete(attempt);
      setCredits(
        (current) =>
          current && {
            ...current,
            balance,
            recent: [
              activation,
              ...current.recent.filter(
                (item) => item.listingId !== listing.id || item.kind !== kind,
              ),
            ],
          },
      );
      setNow(Date.now());
      setSelected(undefined);
      setNotice(
        kind === 'bump'
          ? 'Объявление поднято.'
          : `${kind === 'showcase' ? 'На витрине до' : 'Объявление выделено до'} ${formatPromotionDate(activation.endsAt)}.`,
      );
    } catch (error) {
      if (revision !== request.current) return;
      if (error instanceof ApiError && error.status === 401) signIn();
      if (
        error instanceof ApiError &&
        (error.status === 403 || error.status === 409)
      ) {
        attempts.current.delete(attempt);
        void read().then((data) => {
          if (data) setCredits(data);
        });
        if (error.status === 409) throw error;
        throw new Error(
          'Проверьте доступ к объявлению и подтверждение кабинета.',
          { cause: error },
        );
      }
      throw new Error(
        'Не удалось подтвердить продвижение. Повторите попытку.',
        { cause: error },
      );
    }
  }

  if (!enabled || !credits?.offers?.length) return {};
  const controls: ListingPromotionControls = {
    balance: credits.balance,
    notice,
    hasBump: credits.offers.some(({ kind }) => kind === 'bump'),
    open: (listing, initialKind) => {
      setNow(Date.now());
      setSelected({ listing, initialKind });
      setNotice('');
    },
    activePlacements: (listingId) =>
      (['highlight', 'showcase'] as const).flatMap((kind) => {
        const until = latestActivation(credits.recent, listingId, kind)?.endsAt;
        return until && Date.parse(until) > now ? [{ kind, until }] : [];
      }),
  };
  return {
    controls,
    dialog: selected && (
      <PromotionDialog
        key={selected.listing.id}
        credits={credits}
        listing={selected.listing}
        initialKind={selected.initialKind}
        now={now}
        onClose={() => setSelected(undefined)}
        onActivate={(kind) => activate(selected.listing, kind)}
      />
    ),
  };
}

function PromotionDialog({
  credits,
  listing,
  initialKind,
  now,
  onClose,
  onActivate,
}: {
  credits: Credits;
  listing: Listing;
  initialKind?: PromotionKind | undefined;
  now: number;
  onClose: () => void;
  onActivate: (kind: PromotionKind) => Promise<void>;
}) {
  const title = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<PromotionKind | undefined>(initialKind);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    const element = dialog.current!;
    const focus = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (typeof element.showModal === 'function') element.showModal();
    else element.open = true;
    return () => {
      if (element.open && typeof element.close === 'function') element.close();
      document.body.style.overflow = overflow;
      if (focus instanceof HTMLElement && focus.isConnected)
        focus.focus({ preventScroll: true });
    };
  }, []);

  const options = credits.offers.map((offer) => ({
    ...offer,
    next: nextActivation(
      offer,
      latestActivation(credits.recent, listing.id, offer.kind),
    ),
  }));
  const chosen = options.find((item) => item.kind === kind);
  const canConfirm =
    chosen && chosen.cost <= credits.balance && !(chosen.next > now);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={title}
      aria-describedby={description}
      onCancel={(event) => {
        event.preventDefault();
        if (!sending.current) onClose();
      }}
    >
      <form
        className={styles.form}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!canConfirm || !kind || sending.current) return;
          sending.current = true;
          setBusy(true);
          setError('');
          try {
            await onActivate(kind);
          } catch (failure) {
            setError(
              failure instanceof Error
                ? failure.message
                : 'Не удалось продвинуть объявление.',
            );
          } finally {
            sending.current = false;
            setBusy(false);
          }
        }}
      >
        <h2 id={title}>Продвижение объявления</h2>
        <p id={description}>{listing.title}</p>
        <p>Доступно {formatBonusCredits(credits.balance)}</p>
        <p>
          <Link
            href={promotionTariffsPath}
            target="_blank"
            rel="noopener noreferrer"
          >
            Тарифы и подсказки
          </Link>
        </p>
        <fieldset className={styles.options} disabled={busy}>
          <legend>Способ продвижения</legend>
          {options.map((offer) => {
            const active = offer.next > now;
            const affordable = offer.cost <= credits.balance;
            return (
              <label key={offer.kind} className={styles.offer}>
                <input
                  type="radio"
                  name="promotion"
                  value={offer.kind}
                  checked={offer.kind === kind}
                  disabled={active || !affordable}
                  onChange={() => {
                    setKind(offer.kind);
                    setError('');
                  }}
                />
                <span>
                  <strong>{offerName(offer.kind)}</strong>
                  <span>{formatBonusCredits(offer.cost)}</span>
                  <small>{offerDescription(offer)}</small>
                  {active ? (
                    <small>
                      {offer.kind === 'bump'
                        ? 'Следующее поднятие с'
                        : 'Действует до'}{' '}
                      {formatPromotionDate(new Date(offer.next).toISOString())}
                    </small>
                  ) : (
                    !affordable && <small>Недостаточно бонусов</small>
                  )}
                </span>
              </label>
            );
          })}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {canConfirm && (
          <p>
            После списания останется{' '}
            {formatBonusCredits(credits.balance - chosen.cost)}.
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" disabled={busy} onClick={onClose}>
            Закрыть
          </button>
          <button
            type="submit"
            className="primary"
            disabled={busy || !canConfirm}
          >
            {busy
              ? 'Подтверждаем…'
              : chosen
                ? `Списать ${formatBonusCredits(chosen.cost)}`
                : 'Подтвердить'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
