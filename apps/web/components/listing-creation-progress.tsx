import { Check } from 'lucide-react';
import AuthSkyline from './auth-skyline';
import styles from './listing-creation-progress.module.css';

export function isApartmentCategory(category?: string) {
  return (
    category === 'apartment' ||
    category === 'secondary' ||
    category === 'new_build'
  );
}

export function propertyStepTitle(category?: string) {
  return isApartmentCategory(category)
    ? 'Параметры квартиры'
    : 'Параметры объекта';
}

const steps = [
  'Сделка',
  'Тип объекта',
  'Адрес',
  'Параметры объекта',
  'Фото и видео',
  'Описание',
  'Цена и условия',
  'Предпросмотр',
];

export function ListingCreationProgress({
  step,
  onStepSelect,
  deal,
  property,
  category,
  photosReady = false,
  completedThrough = step - 1,
}: {
  step: number;
  onStepSelect?: (step: number) => void;
  deal?: string | undefined;
  property?: string | undefined;
  category?: string | undefined;
  photosReady?: boolean;
  completedThrough?: number;
}) {
  return (
    <aside className={styles.sidebar}>
      <p className={styles.asideHeading}>Новое объявление</p>
      <nav aria-label="Шаги подачи">
        <ol className={styles.steps}>
          {steps.map((label, index) => {
            const number = index + 1;
            const current = number === step ? 'step' : undefined;
            const visited = number <= completedThrough;
            const pendingPhotos = number === 5 && visited && !photosReady;
            const complete = visited && !pendingPhotos;
            const content = (
              <>
                <span className={styles.stepNumber} aria-hidden="true">
                  {complete ? <Check size={16} strokeWidth={2.4} /> : number}
                </span>
                <span>
                  {number === 4 ? propertyStepTitle(category) : label}
                  {pendingPhotos && <small> · Не готово</small>}
                </span>
              </>
            );
            return (
              <li key={label}>
                {visited && onStepSelect ? (
                  <button
                    className={styles.step}
                    type="button"
                    data-complete={complete || undefined}
                    onClick={() => onStepSelect(number)}
                  >
                    {content}
                  </button>
                ) : (
                  <span
                    className={styles.step}
                    aria-current={current}
                    data-complete={complete || undefined}
                  >
                    {content}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      {(deal || property) && (
        <p className={styles.summary}>
          {deal && <strong>{deal}</strong>}
          {property}
        </p>
      )}
      <AuthSkyline className={styles.skyline} />
    </aside>
  );
}

export function ListingCreationMeter({
  step,
  photoStatus,
}: {
  step: number;
  photoStatus?: string | undefined;
}) {
  const pending = step > 5 && photoStatus;
  return (
    <div className={styles.meter}>
      <p className={styles.counter}>
        Шаг {step} из {steps.length}
      </p>
      <div className={styles.track} aria-hidden="true">
        {steps.map((label, index) => (
          <span
            key={label}
            data-on={index < step || undefined}
            data-pending={index === 4 && pending ? true : undefined}
          />
        ))}
      </div>
      {pending && <span className={styles.pending}>{pending}</span>}
    </div>
  );
}
