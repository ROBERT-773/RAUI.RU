import {
  contactModes,
  visiblePhones,
  type ListingContactSettings,
} from '../lib/contact-settings';
import styles from './listing-contacts.module.css';

function ProfileLink() {
  return (
    <a
      className={styles.profileLink}
      href="/account?section=contacts#contact-settings"
      target="_blank"
      rel="noopener noreferrer"
    >
      Настройки связи в профиле
    </a>
  );
}

export function PreviewContacts({
  settings,
}: {
  settings: ListingContactSettings;
}) {
  const phones = visiblePhones(settings);
  return (
    <section aria-label="Способы связи">
      <h3>Способы связи</h3>
      {settings.mode !== 'calls' && <p>Сообщение на портале</p>}
      {phones.map((phone, index) => (
        <p key={phone.id}>
          Телефон {index + 1}: {phone.phone}
        </p>
      ))}
      {settings.mode === 'calls' && !phones.length && (
        <p>
          {settings.canEdit
            ? 'Телефон для звонков ещё не выбран.'
            : 'Публичный номер пока недоступен.'}
        </p>
      )}
      {settings.canEdit === false ? (
        <p>Способ связи задаёт автор объявления.</p>
      ) : (
        <p>
          <ProfileLink />
        </p>
      )}
    </section>
  );
}

export default function ListingContacts({
  settings,
  disabled,
  onSelect,
  onRetry,
}: {
  settings: ListingContactSettings | null;
  disabled: boolean;
  onSelect: (ids: string[]) => void;
  onRetry: () => void;
}) {
  if (!settings)
    return (
      <section aria-label="Контакты объявления">
        <h3>Контакты объявления</h3>
        <p>Не удалось загрузить контакты.</p>
        <button type="button" disabled={disabled} onClick={onRetry}>
          Обновить контакты
        </button>
      </section>
    );
  if (settings.canEdit === false)
    return <PreviewContacts settings={settings} />;
  const canChooseMode = settings.profileMode === 'both';
  return (
    <section className="listing-contacts" aria-label="Контакты объявления">
      <h3>Контакты объявления</h3>
      <p>
        {!canChooseMode && contactModes[settings.mode] + '. '}
        <ProfileLink />
      </p>
      {!canChooseMode && settings.mode === 'messages' && (
        <p>
          {settings.publicationPhoneRequired
            ? 'Выберите свой номер для подачи объявления. В этом режиме покупатели увидят только возможность написать.'
            : 'При этом режиме посетители видят только возможность написать.'}
        </p>
      )}
      {settings.phones.length > 0 ? (
        <fieldset disabled={disabled}>
          <legend>Номера для этого объявления</legend>
          {canChooseMode &&
            settings.publicationPhoneRequired &&
            !settings.selectedPhoneIds.length && (
              <p>
                Для подачи выберите свой номер. В режиме «Только сообщения» он
                скрыт.
              </p>
            )}
          <p>
            {settings.phones.length > 1 && 'Выберите до двух номеров. '}
            Выбор сохраняется сразу.
          </p>
          {settings.phones.map((option) => {
            const index = settings.selectedPhoneIds.indexOf(option.id);
            const checked = index !== -1;
            return (
              <label key={option.id} className="check-row">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && settings.selectedPhoneIds.length >= 2}
                  onChange={() =>
                    onSelect(
                      checked
                        ? settings.selectedPhoneIds.filter(
                            (id) => id !== option.id,
                          )
                        : [...settings.selectedPhoneIds, option.id],
                    )
                  }
                />
                <span>
                  {checked && `Телефон ${index + 1}: `}
                  {option.phone}
                </span>
              </label>
            );
          })}
        </fieldset>
      ) : (
        <p>Сохраните контактный номер в профиле продавца.</p>
      )}
      {settings.phones.length < 2 && (
        <p>
          <a
            className={styles.profileLink}
            href="/account?section=contacts#additional-contact-phone"
            target="_blank"
            rel="noopener noreferrer"
          >
            {settings.phones.length
              ? 'Добавить второй номер'
              : 'Добавить номер'}
          </a>
          <br />
          После добавления обновите контакты и выберите номер.
        </p>
      )}
      <button type="button" disabled={disabled} onClick={onRetry}>
        Обновить контакты
      </button>
    </section>
  );
}
