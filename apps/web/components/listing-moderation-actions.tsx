import type { ReactNode } from 'react';

type Props = {
  status: string;
  withdrawDisabled: boolean;
  previewDisabled: boolean;
  onWithdraw: () => void;
  onPreview: () => void;
  compact?: boolean;
  children: ReactNode;
};

export default function ListingModerationActions({
  status,
  withdrawDisabled,
  previewDisabled,
  onWithdraw,
  onPreview,
  compact,
  children,
}: Props) {
  return (
    <>
      {['processing', 'moderation'].includes(status) && (
        <button type="button" disabled={withdrawDisabled} onClick={onWithdraw}>
          {status === 'moderation'
            ? 'Отозвать с модерации'
            : 'Вернуть в черновик'}
        </button>
      )}
      {['draft', 'paused', 'rejected', 'processing'].includes(status) && (
        <>
          {children}
          <button
            type="button"
            className="primary"
            disabled={previewDisabled}
            onClick={onPreview}
          >
            {compact ? 'Предпросмотр' : 'Перейти к предпросмотру'}
          </button>
        </>
      )}
    </>
  );
}
