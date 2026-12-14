import { Check } from 'lucide-react';
import AuthSkyline from './auth-skyline';
import styles from './listing-creation-progress.module.css';

const steps = [
  'Сделка',
  'Тип объекта',
  'Адрес',
  'Характеристики',
  'Цена и условия',
  'Фотографии и описание',
  'Предпросмотр',
];
const splitApartmentSteps = [
  ...steps.slice(0, 3),
  'Параметры квартиры',
  'Фото и видео',
  'Описание',
  steps[4]!,
  steps[6]!,
];

export function ListingCreationProgress({
  step,
  onStepSelect,
  deal,
  property,
  apartmentSteps = false,
  choosingType = false,
}: {
  step: number;
  onStepSelect?: (step: number) => void;
  deal?: string | undefined;
  property?: string | undefined;
  apartmentSteps?: boolean;
  choosingType?: boolean;
}) {
  const labels = choosingType
    ? steps.slice(0, 2)
    : apartmentSteps
      ? splitApartmentSteps
      : steps;
  return (
    <aside className={styles.sidebar}>
      <p className={styles.asideHeading}>Новое объявление</p>
      <nav aria-label="Шаги подачи">
        <ol className={styles.steps}>
          {labels.map((label, index) => {
            const number = index + 1;
            const current = number === step ? 'step' : undefined;
            const complete = number < step;
            const content = (
              <>
                <span className={styles.stepNumber} aria-hidden="true">
                  {complete ? <Check size={16} strokeWidth={2.4} /> : number}
                </span>
                <span>{label}</span>
              </>
            );
            return (
              <li key={label}>
                {complete && onStepSelect ? (
                  <button
                    className={styles.step}
                    type="button"
                    data-complete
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
  apartmentSteps = false,
  choosingType = false,
}: {
  step: number;
  apartmentSteps?: boolean;
  choosingType?: boolean;
}) {
  const labels = apartmentSteps ? splitApartmentSteps : steps;
  return (
    <div className={styles.meter}>
      <p className={styles.counter}>
        Шаг {step}
        {!choosingType && ` из ${labels.length}`}
      </p>
      {!choosingType && (
        <div className={styles.track} aria-hidden="true">
          {labels.map((label, index) => (
            <span key={label} data-on={index < step || undefined} />
          ))}
        </div>
      )}
    </div>
  );
}
