import styles from './listing-author-media.module.css';

export default function ListingUploadControl({
  kind,
  disabled,
  onFiles,
}: {
  kind: 'photo' | 'floor_plan';
  disabled: boolean;
  onFiles: (files: File[]) => void;
}) {
  const photos = kind === 'photo';
  return (
    <div
      className={photos ? undefined : 'listing-upload'}
      role="group"
      aria-label={photos ? 'Загрузка фотографий' : 'Загрузка планировки'}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        if (!disabled) onFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <label className={photos ? styles.addTile : undefined}>
        {photos && <span aria-hidden="true">＋</span>}
        {photos ? 'Добавить фото' : 'Добавить планировку'}
        <input
          aria-label={photos ? 'Добавить фотографию' : 'Добавить планировку'}
          type="file"
          multiple={photos}
          accept="image/jpeg,image/png,image/webp"
          disabled={disabled}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (files.length && !disabled) onFiles(files);
          }}
        />
      </label>
      {!photos && <small>Или перетащите сюда файл планировки</small>}
    </div>
  );
}
