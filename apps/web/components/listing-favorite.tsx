'use client';
import { useState } from 'react';
import { api, track } from '../lib/client';
import MapIcon from './map-icon';
import { useAccountAction } from './use-account-action';
import { publishFavorite, useListingMark } from './use-listing-mark';
import styles from './listing-icon-actions.module.css';

export default function ListingFavorite({
  id,
  onChange,
}: {
  id: string;
  onChange?: ((saved: boolean) => void) | undefined;
}) {
  const { favorite, actor, identity } = useListingMark(id);
  const [notice, setNotice] = useState<{ actor: number; text: string } | null>(
    null,
  );
  const { run, dialog } = useAccountAction((text) =>
    setNotice({ actor, text }),
  );
  async function toggle() {
    const epoch = identity.current;
    if (favorite)
      await api('v1/account/collections/favorite/' + id, 'DELETE', undefined, {
        requireSession: true,
      });
    else
      await api(
        'v1/account/collections/favorite',
        'POST',
        { listingId: id },
        {
          requireSession: true,
        },
      );
    if (epoch !== identity.current) return;
    publishFavorite(id, !favorite);
    track({
      type: favorite ? 'favorite_removed' : 'favorite_added',
      listingId: id,
    });
    setNotice({
      actor: epoch,
      text: favorite ? 'Удалено из избранного.' : 'Добавлено в избранное.',
    });
    onChange?.(!favorite);
  }
  return (
    <>
      <button
        className={styles.heart}
        type="button"
        aria-pressed={favorite}
        aria-label={favorite ? 'Убрать из избранного' : 'Добавить в избранное'}
        data-tip="Избранное"
        onClick={(event) =>
          run(event, 'Войдите, чтобы добавить в избранное', toggle)
        }
      >
        <MapIcon name="heart" />
      </button>
      {dialog}
      {notice?.actor === actor && <small role="status">{notice.text}</small>}
    </>
  );
}
