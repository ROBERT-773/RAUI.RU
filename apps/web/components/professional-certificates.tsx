'use client';

import { useId, useState } from 'react';
import type { ProfessionalCertificate } from '../lib/professional-directory';
import s from './professional-profile-editor.module.css';

const formats = new Map([
  ['pdf', 'application/pdf'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
]);
const supported = new Set(formats.values());

export default function ProfessionalCertificates({
  records,
  profilePublished,
  path,
  busy,
  status,
  onUpload,
  onVisibility,
  onDelete,
}: {
  records: ProfessionalCertificate[];
  profilePublished: boolean;
  path: string;
  busy: boolean;
  status: string;
  onUpload: (file: File, mime: string, title: string) => Promise<boolean>;
  onVisibility: (id: string, published: boolean) => void;
  onDelete: (id: string) => void;
}) {
  const formId = useId();
  const [validation, setValidation] = useState('');
  const atLimit = records.length >= 10;
  return (
    <section
      className={s.certificateSection}
      aria-labelledby={formId + '-heading'}
    >
      <h3 id={formId + '-heading'}>Дипломы и сертификаты</h3>
      <p className={s.hint} id={formId + '-hint'}>
        PDF, JPG, PNG или WebP, до 10 МБ. Новый документ сначала доступен в
        кабинете.
      </p>
      <p className={s.hint}>Добавлено {records.length} из 10</p>
      {records.length > 0 && (
        <ul className={s.certificateList}>
          {records.map((document, index) => {
            const title = document.title || 'Сертификат ' + (index + 1);
            const pdf = document.mediaType === 'application/pdf';
            return (
              <li key={document.id} className={s.certificateItem}>
                <div>
                  <a
                    href={
                      '/api/' +
                      path +
                      '/certificates/' +
                      encodeURIComponent(document.id)
                    }
                    {...(pdf
                      ? { download: 'certificate.pdf' }
                      : { target: '_blank', rel: 'noreferrer' })}
                  >
                    {title}
                  </a>
                  <p className={s.hint}>
                    {pdf ? 'PDF' : 'Изображение'} ·{' '}
                    {document.published
                      ? profilePublished
                        ? 'В публичном профиле'
                        : 'Виден после публикации профиля'
                      : 'Виден в кабинете'}
                  </p>
                </div>
                <div className={s.certificateActions}>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      aria-label={
                        'Показывать документ «' +
                        title +
                        '» в публичном профиле'
                      }
                      checked={document.published}
                      disabled={busy}
                      onChange={(event) =>
                        onVisibility(document.id, event.currentTarget.checked)
                      }
                    />
                    Показывать в профиле
                  </label>
                  <button
                    type="button"
                    aria-label={'Удалить документ «' + title + '»'}
                    disabled={busy}
                    onClick={() => onDelete(document.id)}
                  >
                    Удалить
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!atLimit && (
        <form
          className={s.certificateForm}
          onChange={() => setValidation('')}
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const form = event.currentTarget;
            const data = new FormData(form);
            const title = String(data.get('title') ?? '').trim();
            const file =
              form.querySelector<HTMLInputElement>('input[type="file"]')
                ?.files?.[0];
            if (!title) {
              setValidation('Введите название документа.');
              form.querySelector<HTMLInputElement>('[name="title"]')?.focus();
              return;
            }
            if (!file) return;
            const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
            const mime = supported.has(file.type)
              ? file.type
              : formats.get(extension);
            if (!mime || file.size === 0 || file.size > 10 * 1024 * 1024) {
              setValidation(
                'Выберите PDF, JPG, PNG или WebP размером до 10 МБ.',
              );
              return;
            }
            if (await onUpload(file, mime, title)) form.reset();
          }}
        >
          <label>
            Название документа
            <input name="title" maxLength={80} required disabled={busy} />
          </label>
          <label>
            Фото или PDF
            <input
              type="file"
              name="document"
              accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"
              aria-describedby={formId + '-hint'}
              required
              disabled={busy}
            />
          </label>
          <button type="submit" disabled={busy}>
            Сохранить документ
          </button>
        </form>
      )}
      {(validation || status) && <p role="status">{validation || status}</p>}
    </section>
  );
}
