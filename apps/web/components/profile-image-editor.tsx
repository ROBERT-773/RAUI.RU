'use client';
import Image from 'next/image';
import { ImagePlus } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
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

type Props = {
  path: string;
  agency: boolean;
  imageId: string | null;
  name?: string;
  suggestedPhoto?: boolean;
  disabled: boolean;
  onBusy: (value: boolean) => void;
  onImage: (id: string | null) => void;
  onDenied: () => void;
  onNoProfile: () => void;
};
export default function ProfileImageEditor({
  path,
  agency,
  imageId,
  name = '',
  suggestedPhoto = false,
  disabled,
  onBusy,
  onImage,
  onDenied,
  onNoProfile,
}: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [zoom, setZoom] = useState(1);
  const [horizontal, setHorizontal] = useState(0.5);
  const [vertical, setVertical] = useState(0.5);
  const cropPreview = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [importing, setImporting] = useState(false);
  const titleId = useId(),
    hintId = useId();
  const input = useRef<HTMLInputElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const active = useRef(false),
    running = useRef(false);
  const label = agency ? 'Логотип агентства' : 'Фото агента';
  const imagePath = path + '/image';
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
          setError('Выберите фото размером до 40 мегапикселей.');
          return;
        }
        setBitmap(decoded);
      } catch {
        if (active) setError('Не удалось открыть фото. Выберите другой файл.');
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
    setBitmap(null);
    setFile(null);
    if (input.current) input.current.value = '';
  }
  function chooseFile(next: File | null) {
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
      onImage(value.profile.imageId ?? null);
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
  async function change(action: 'upload' | 'remove' | 'refresh') {
    if (disabled || running.current) return;
    restoreFocus.current = Boolean(
      input.current?.form?.contains(document.activeElement),
    );
    running.current = true;
    onBusy(true);
    setStatus('');
    setError('');
    try {
      if (action === 'refresh') {
        await refresh();
        return;
      }
      let result: { imageId: string | null };
      if (action === 'upload') {
        if (!file || (!agency && !cropPreview.current)) return;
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
            clearFile();
            setError('Не удалось прочитать файл. Выберите его снова.');
          }
          return;
        }
        if (!active.current) return;
        result = await api(imagePath, 'PUT', {
          filename: upload.name,
          mime: upload.type,
          base64,
          expectedImageId: imageId,
        });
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
        action === 'remove' ? 'Изображение удалено.' : 'Изображение сохранено.',
      );
    } catch (failure) {
      if (!active.current) return;
      if (failure instanceof ApiError) {
        if (failure.status === 401 || failure.status === 403) {
          onDenied();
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
      clearFile();
      setError(
        failure instanceof ApiError && [404, 409].includes(failure.status)
          ? 'Изображение уже изменилось. Проверьте текущую версию перед следующим действием.'
          : 'Не удалось подтвердить изменение. Проверьте текущее изображение перед повтором.',
      );
      await refresh();
    } finally {
      running.current = false;
      if (active.current) onBusy(false);
    }
  }
  return (
    <section className={styles.imageEditor} aria-labelledby={titleId}>
      <h3 id={titleId}>{label}</h3>
      {!imageId && (
        <p>
          {agency
            ? 'Добавьте логотип, чтобы клиенты узнавали ваше агентство.'
            : 'Добавьте своё фото, чтобы клиенты узнавали вас при встрече.'}
        </p>
      )}
      {!agency && bitmap ? (
        <canvas
          ref={cropPreview}
          className={styles.cropPreview}
          width={512}
          height={512}
          role="img"
          aria-label="Предпросмотр круглого аватара"
        />
      ) : imageId ? (
        <Image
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
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void change('upload');
        }}
      >
        <label className={styles.pickImage}>
          <ImagePlus size={19} aria-hidden="true" />
          {agency ? 'Выбрать логотип' : 'Выбрать фото'}
          <input
            ref={input}
            type="file"
            aria-describedby={hintId}
            accept={allowedTypes.join(',')}
            disabled={disabled || needsRefresh || importing}
            onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
          />
        </label>
        <p id={hintId} className={styles.fileHint}>
          {file ? file.name : fileHint}
        </p>
        {!agency && suggestedPhoto && (
          <button
            type="button"
            disabled={disabled || needsRefresh || importing}
            onClick={() => void importPhoto()}
          >
            {importing ? 'Загружаем фото…' : 'Выбрать фото из соцсети'}
          </button>
        )}
        {!agency && bitmap && (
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
          {imageId && (
            <button
              type="button"
              disabled={disabled || needsRefresh}
              onClick={() => void change('remove')}
            >
              {agency ? 'Удалить логотип' : 'Использовать инициалы'}
            </button>
          )}
          {needsRefresh && (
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
      {status && <p role="status">{status}</p>}
    </section>
  );
}
