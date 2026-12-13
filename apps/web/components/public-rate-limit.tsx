'use client';

export default function PublicRateLimit({
  title,
  retryAfterSeconds,
}: {
  title: string;
  retryAfterSeconds: number | undefined;
}) {
  return (
    <main id="content">
      <h1>{title}</h1>
      <p role="status">
        {retryAfterSeconds && retryAfterSeconds <= 3600
          ? `Сервис временно занят. Повторите через ${retryAfterSeconds} сек.`
          : 'Сервис временно занят. Повторите загрузку чуть позже.'}
      </p>
      <button
        type="button"
        className="primary"
        onClick={() => location.reload()}
      >
        Повторить загрузку
      </button>
    </main>
  );
}
