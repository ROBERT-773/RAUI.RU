'use client';
import Image from 'next/image';
import { ImagePlus } from 'lucide-react';
import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from 'react';
import { api, ApiError } from '../lib/client';
import { centerAvatarCrop } from '../lib/avatar';
import { InitialAvatar } from './professional-identity';
import styles from './professional-identity.module.css';

const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
const fileHint = 'JPG, PNG или WebP, до 10 МБ.';

export function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]!);
    reader.onerror = () => reject(new Error('Не удалось прочитать файл.'));
    reader.readAsDataURL(file);
  });
}

export type PortraitSelection = 'empty' | 'preparing' | 'ready' | 'blocked';
export type PortraitHandle = { upload: () => Promise<boolean> };
type Props = {
  ref?: Ref<PortraitHandle>;
  onSelection?: (value: PortraitSelection) => void;
  path: string;
  agency: boolean;
  imageId: string | null;
  imageUnavailable?: boolean;
  onImageError?: () => void;
  name?: string;
  suggestedPhoto?: boolean;
  disabled: boolean;
  onBusy: (value: boolean) => void;
  onImage: (id: string | null) => void;
  onDenied: () => void;
  onNoProfile: () => void;
};
export default function ProfileImageEditor({
  ref,
  onSelection,
  path,
  agency,
  imageId,
  imageUnavailable,
  onImageError,
  name = '',
  suggestedPhoto = false,
  disabled,
  onBusy,
  onImage,
  onDenied,
  onNoProfile,
}: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [selectedVersion, setSelectedVersion] = useState(imageId);
  const staleCrop = !agency && file !== null && selectedVersion !== imageId;
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [zoom, setZoom] = useState(1);
  const [horizontal, setHorizontal] = useState(0.5);
  const [vertical, setVertical] = useState(0.5);
  const cropPreview = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [importing, setImporting] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const titleId = useId(),
    hintId = useId();
  const input = useRef<HTMLInputElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const active = useRef(false),
    running = useRef(false);
  const label = agency ? 'Логотип агентства' : 'Фото агента';
  const imagePath = path + '/image';
  const selection =
    needsRefresh || unreadable || staleCrop
      ? 'blocked'
      : importing || (file && !bitmap)
        ? 'preparing'
        : file
          ? 'ready'
          : 'empty';
  useLayoutEffect(() => {
    if (!agency) onSelection?.(selection);
  }, [agency, onSelection, selection]);
  // The profile form holds the same lock as the standalone photo action.
  useImperativeHandle(ref, () => ({
    upload: async () => {
      if (!active.current || selection !== 'ready') return false;
      return (await change('upload', true)) === true;
    },
  }));
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (agency || !file) return;
    let active = true;
    let decoded: ImageBitmap | null = null;
    void (async () => {
      try {
        decoded = await createImageBitmap(file);
        if (!active) {
          decoded.close();
          return;
        }
        if (decoded.width * decoded.height > 40_000_000) {
          decoded.close();
          setUnreadable(true);
          setError('Выберите фото размером до 40 мегапикселей.');
          return;
        }
        setBitmap(decoded);
      } catch {
        if (active) {
          setUnreadable(true);
          setError('Не удалось открыть фото. Выберите другой файл.');
        }
      }
    })();
    return () => {
      active = false;
      decoded?.close();
    };
  }, [agency, file]);
  useEffect(() => {
    const canvas = cropPreview.current;
    if (!canvas || !bitmap) return;
    const { x, y, size } = centerAvatarCrop(
      bitmap.width,
      bitmap.height,
      zoom,
      horizontal,
      vertical,
    );
    const context = canvas.getContext('2d');
    context?.clearRect(0, 0, canvas.width, canvas.height);
    context?.drawImage(
      bitmap,
      x,
      y,
      size,
      size,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  }, [bitmap, horizontal, vertical, zoom]);
  useEffect(() => {
    if (disabled || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.activeElement === document.body)
      (retry.current ?? input.current)?.focus();
  }, [disabled]);

  function clearFile() {
    setUnreadable(false);
    setBitmap(null);
    setFile(null);
    if (input.current) input.current.value = '';
  }
  function chooseFile(next: File | null) {
    setSelectedVersion(imageId);
    setUnreadable(false);
    setStatus('');
    setError('');
    setBitmap(null);
    setZoom(1);
    setHorizontal(0.5);
    setVertical(0.5);
    if (
      next &&
      (!allowedTypes.includes(next.type) ||
        next.size < 1 ||
        next.size > 10 * 1024 * 1024)
    ) {
      clearFile();
      if (!agency) setUnreadable(true);
      setError('Выберите непустое изображение. ' + fileHint);
      return;
    }
    setFile(next);
  }
  async function importPhoto() {
    setImporting(true);
    setError('');
    try {
      const response = await fetch('/api/v1/auth/social/profile-avatar', {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Photo unavailable');
      const bytes = await response.blob();
      if (active.current) {
        if (input.current) input.current.value = '';
        chooseFile(new File([bytes], 'avatar.webp', { type: bytes.type }));
      }
    } catch {
      if (active.current)
        setError(
          'Фото из соцсети недоступно. Вы можете загрузить фото с устройства.',
        );
    } finally {
      if (active.current) setImporting(false);
    }
  }
  async function refresh() {
    try {
      const value = await api<{ profile: { imageId?: string | null } | null }>(
        path,
      );
      if (!active.current) return;
      if (value.profile === null) {
        onNoProfile();
        return;
      }
      const current = value.profile.imageId ?? null;
      if (current !== imageId) {
        clearFile();
        if (!agency) {
          setError('');
          setStatus(
            current
              ? 'Показана последняя версия фото из профиля. Проверьте её перед заменой.'
              : 'Фото удалено. Теперь в карточке показаны инициалы.',
          );
        }
      } else if (file && !agency) {
        setError(
          'Фото не сохранено. Кадр остался на месте. Повторите загрузку.',
        );
      }
      onImage(current);
      setNeedsRefresh(false);
    } catch (failure) {
      if (!active.current) return;
      if (failure instanceof ApiError && [401, 403].includes(failure.status)) {
        onDenied();
        return;
      }
      setNeedsRefresh(true);
      setError('Не удалось проверить текущее изображение. Повторите проверку.');
    }
  }
  async function change(
    action: 'upload' | 'remove' | 'refresh',
    fromProfile = false,
  ) {
    if ((!fromProfile && disabled) || running.current) return;
    restoreFocus.current = Boolean(
      input.current?.form?.contains(document.activeElement),
    );
    running.current = true;
    if (!fromProfile) onBusy(true);
    setStatus('');
    setError('');
    try {
      if (action === 'refresh') {
        await refresh();
        return;
      }
      let result: { imageId: string | null };
      if (action === 'upload') {
        if (
          !file ||
          needsRefresh ||
          staleCrop ||
          (!agency && !cropPreview.current)
        )
          return;
        let base64: string;
        let upload = file;
        try {
          const canvas = cropPreview.current;
          if (!agency && canvas) {
            const crop = await new Promise<Blob | null>((resolve) =>
              canvas.toBlob(resolve, 'image/webp', 0.9),
            );
            if (!crop) throw new Error('Empty image');
            upload = new File(
              [crop],
              crop.type === 'image/webp' ? 'avatar.webp' : 'avatar.png',
              { type: crop.type },
            );
          }
          base64 = await readFileBase64(upload);
        } catch {
          if (active.current) {
            setError('Не удалось подготовить изображение. Повторите загрузку.');
          }
          return;
        }
        if (!active.current) return;
        result = await api(imagePath, 'PUT', {
          filename: upload.name,
          mime: upload.type,
          base64,
          expectedImageId: agency ? imageId : selectedVersion,
        });
        if (!result?.imageId) throw new Error('Missing image ID');
      } else {
        if (!imageId) return;
        result = await api(
          imagePath + '/' + encodeURIComponent(imageId),
          'DELETE',
        );
      }
      if (!active.current) return;
      onImage(result.imageId);
      clearFile();
      setStatus(
        action === 'remove'
          ? 'Изображение удалено.'
          : agency
            ? 'Изображение сохранено.'
            : 'Фото сохранено.',
      );
      return true;
    } catch (failure) {
      if (!active.current) return;
      if (failure instanceof ApiError) {
        if (failure.status === 401 || failure.status === 403) {
          onDenied();
          return;
        }
        if (failure.status === 429) {
          setError(failure.message);
          return;
        }
        if (
          failure.status === 400 ||
          failure.status === 413 ||
          failure.status === 415 ||
          failure.status === 422
        ) {
          setError('Файл не принят. Выберите другое изображение. ' + fileHint);
          return;
        }
      }
      if (agency || action === 'remove') clearFile();
      setError(
        failure instanceof ApiError && [404, 409].includes(failure.status)
          ? 'Изображение уже изменилось. Проверьте текущую версию перед следующим действием.'
          : 'Не удалось подтвердить изменение. Проверьте текущее изображение перед повтором.',
      );
      await refresh();
    } finally {
      running.current = false;
      if (!fromProfile && active.current) onBusy(false);
    }
  }
  return (
    <section className={styles.imageEditor} aria-labelledby={titleId}>
      <h3 id={titleId}>{label}</h3>
      {!imageId && !file && !unreadable && (
        <p>
          {agency
            ? 'Добавьте логотип, чтобы клиенты узнавали ваше агентство.'
            : 'Добавьте своё фото, чтобы клиенты узнавали вас при встрече.'}
        </p>
      )}
      {!agency && bitmap && !staleCrop ? (
        <canvas
          ref={cropPreview}
          className={styles.cropPreview}
          width={512}
          height={512}
          role="img"
          aria-label="Предпросмотр круглого аватара"
        />
      ) : imageId && !imageUnavailable ? (
        <Image
          onError={onImageError}
          className={agency ? styles.logo : styles.portrait}
          width={80}
          height={80}
          src={'/api/' + imagePath + '/' + encodeURIComponent(imageId)}
          alt={label}
          unoptimized
        />
      ) : agency ? null : (
        <InitialAvatar name={name} />
      )}
      {imageUnavailable && !file && (
        <div>
          <p role="status">
            {agency
              ? 'Не удалось показать сохранённый логотип.'
              : 'Не удалось показать сохранённое фото.'}
          </p>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void change('refresh')}
          >
            {agency ? 'Повторить загрузку логотипа' : 'Повторить загрузку фото'}
          </button>
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void change('upload');
        }}
      >
        <label className={styles.pickImage}>
          <ImagePlus size={19} aria-hidden="true" />
          {agency
            ? 'Выбрать логотип'
            : imageId || file
              ? 'Выбрать другое фото'
              : 'Выбрать фото'}
          <input
            ref={input}
            type="file"
            aria-describedby={hintId}
            accept={allowedTypes.join(',')}
            disabled={disabled || needsRefresh || importing}
            onChange={(event) => {
              const next = event.target.files?.[0];
              if (!next) return;
              chooseFile(next);
              // Keep the crop in state and allow picking the same file after a conflict.
              if (!agency) event.target.value = '';
            }}
          />
        </label>
        <p id={hintId} className={styles.fileHint}>
          {file ? file.name : fileHint}
        </p>
        {staleCrop && (
          <p role="alert">
            Фото в профиле изменилось. Проверьте текущий портрет и выберите файл
            заново для замены.
          </p>
        )}
        {!agency && file && !unreadable && !needsRefresh && !staleCrop && (
          <p role="status" className={styles.selectionNotice}>
            {bitmap
              ? 'Фото выбрано. Сохраните его здесь или нажмите «Сохранить профиль».'
              : 'Готовим фото…'}
          </p>
        )}
        {!agency && suggestedPhoto && (
          <button
            type="button"
            disabled={disabled || needsRefresh || importing}
            onClick={() => void importPhoto()}
          >
            {importing ? 'Загружаем фото…' : 'Выбрать фото из соцсети'}
          </button>
        )}
        {!agency && bitmap && !staleCrop && (
          <fieldset className={styles.cropControls}>
            <legend>Кадрирование</legend>
            <label>
              Масштаб
              <input
                type="range"
                min="1"
                max="3"
                step="0.05"
                value={zoom}
                disabled={disabled}
                onChange={(event) => setZoom(Number(event.target.value))}
              />
            </label>
            <label>
              По горизонтали
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                value={horizontal}
                disabled={disabled}
                onChange={(event) => setHorizontal(Number(event.target.value))}
              />
            </label>
            <label>
              По вертикали
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                value={vertical}
                disabled={disabled}
                onChange={(event) => setVertical(Number(event.target.value))}
              />
            </label>
          </fieldset>
        )}
        <div className={styles.imageActions}>
          {(agency || (file && !unreadable && !needsRefresh && !staleCrop)) && (
            <button
              type="submit"
              disabled={
                disabled ||
                !file ||
                (!agency && !bitmap) ||
                needsRefresh ||
                importing
              }
            >
              {imageId ? 'Заменить' : 'Загрузить'} {agency ? 'логотип' : 'фото'}
            </button>
          )}
          {!agency && (file || unreadable) && !needsRefresh && (
            <button
              type="button"
              disabled={disabled || importing}
              onClick={() => {
                clearFile();
                setError('');
                input.current?.focus();
              }}
            >
              Отменить выбор
            </button>
          )}
          {imageId && (agency || !file || needsRefresh) && (
            <button
              type="button"
              disabled={disabled || needsRefresh}
              onClick={() => void change('remove')}
            >
              {agency ? 'Удалить логотип' : 'Использовать инициалы'}
            </button>
          )}
          {needsRefresh && (!imageUnavailable || file) && (
            <button
              ref={retry}
              type="button"
              disabled={disabled}
              onClick={() => void change('refresh')}
            >
              Проверить текущее изображение
            </button>
          )}
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {status && !imageUnavailable && <p role="status">{status}</p>}
    </section>
  );
}
