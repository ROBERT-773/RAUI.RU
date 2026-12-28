export default function ListingModerationHints({
  photosReady,
  readyPhotos,
  hasUnsavedChanges,
  offerError,
  descriptionTooShort,
  missingFieldNames,
}: {
  photosReady: boolean;
  readyPhotos: number;
  hasUnsavedChanges: boolean;
  offerError: string | undefined;
  descriptionTooShort: boolean;
  missingFieldNames: string[];
}) {
  return (
    <>
      {!photosReady && (
        <p>
          Для отправки нужно от 3 до 21 обработанной фотографии. Сейчас готово:{' '}
          {readyPhotos}.{' '}
          {readyPhotos < 3
            ? `До минимума осталось: ${3 - readyPhotos}.`
            : 'Дождитесь завершения проверки.'}
        </p>
      )}
      {hasUnsavedChanges && <p>Сохраните изменения перед отправкой.</p>}
      {offerError && <p>{offerError}</p>}
      {descriptionTooShort && (
        <p>Перед отправкой сохраните описание длиной не менее 15 символов.</p>
      )}
      {missingFieldNames.length > 0 && (
        <p>
          Заполните обязательные характеристики: {missingFieldNames.join('; ')}.
        </p>
      )}
    </>
  );
}
