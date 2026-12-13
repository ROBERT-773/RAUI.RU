'use client';

import {
  ArrowLeft,
  ArrowRight,
  Check,
  ImageIcon,
  LoaderCircle,
  MapPin,
  PencilLine,
  Sparkles,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { dealLabel, formatListingPrice } from '../lib/labels';
import { suggestListingDescription } from '../lib/listing-description-suggestion';
import { ListingInlineEdit } from './listing-inline-edit';
import PhotoUploader, { type StoredUploaderPhoto } from './photo-uploader';

const steps = ['Основное', 'Фото', 'Параметры и цена', 'Публикация'] as const;
const stepNumbers = [0, 1, 2, 3] as const;
const propertyTypes = {
  apartment: 'Квартира',
  room: 'Комната',
  house: 'Дом',
  land: 'Участок',
  commercial: 'Коммерческая недвижимость',
  garage: 'Гараж или машино-место',
} as const;
const deals = ['sale', 'long_rent', 'short_rent'] as const;

export type ListingEditorStep = (typeof stepNumbers)[number];
export type ListingEditorValues = {
  deal: (typeof deals)[number];
  propertyType: keyof typeof propertyTypes | '';
  title: string;
  description: string;
  address: string;
  rooms: string;
  area: string;
  price: string;
};
export type ListingEditorSnapshot = {
  values: ListingEditorValues;
  files: File[];
  existingPhotos: StoredUploaderPhoto[];
  step: ListingEditorStep;
};
export type ListingEditorProps = {
  /** Mount a new editor, keyed by its draft or listing ID, after initial data is ready. */
  initialValues?: Partial<ListingEditorValues>;
  initialPhotos?: readonly StoredUploaderPhoto[];
  initialStep?: ListingEditorStep;
  mode?: 'create' | 'edit';
  minPhotosForPublication?: number;
  /** Receives a full snapshot on every save. The persistence layer owns upserts and upload deduplication. */
  onSaveDraft?: (snapshot: ListingEditorSnapshot) => void | Promise<void>;
  onPublish: (snapshot: ListingEditorSnapshot) => void | Promise<void>;
};

const emptyValues: ListingEditorValues = {
  deal: 'sale',
  propertyType: '',
  title: '',
  description: '',
  address: '',
  rooms: '',
  area: '',
  price: '',
};
const titleLimit = 120;
const descriptionLimit = 4_000;
const control =
  'tw:block tw:min-h-11 tw:w-full tw:min-w-0 tw:rounded-premium-control tw:border tw:border-premium-border tw:bg-premium-surface tw:px-3.5 tw:py-2.5 tw:text-[0.9375rem] tw:text-premium-ink tw:placeholder:text-premium-muted tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-premium-accent tw:[&[aria-invalid=true]]:border-premium-danger';
const button =
  'tw:inline-flex tw:min-h-11 tw:items-center tw:justify-center tw:gap-2 tw:rounded-premium-control tw:border tw:px-4 tw:py-2 tw:text-sm tw:font-semibold tw:focus-visible:outline-2 tw:focus-visible:outline-offset-3 tw:focus-visible:outline-premium-accent tw:disabled:cursor-not-allowed tw:disabled:opacity-55 tw:motion-safe:transition-[background-color,scale] tw:motion-safe:active:scale-[0.98]';
const primary = `${button} tw:border-transparent tw:bg-premium-accent tw:text-white tw:hover:bg-[var(--raui-editor-hover)]`;
const secondary = `${button} tw:border-premium-border tw:bg-premium-surface tw:text-premium-ink tw:hover:bg-premium-canvas`;
const suggestionButton = `${button} tw:border-premium-border tw:bg-premium-tint tw:px-3 tw:text-premium-indigo tw:hover:border-premium-accent tw:aria-disabled:cursor-wait`;
const descriptionMessages = {
  idle: '',
  loading: 'Генерируем описание…',
  empty: 'Добавьте пару слов об объекте, чтобы составить описание.',
  done: 'Описание готово. Его можно отредактировать.',
};

type FieldName = keyof ListingEditorValues | 'photos';
type Validation = { field: FieldName; message: string };

function parseAmount(value: string) {
  const cleaned = value.trim().replace(/\s/g, '').replace(',', '.');
  return /^\d+(?:\.\d+)?$/.test(cleaned) ? Number(cleaned) : Number.NaN;
}

function validate(
  values: ListingEditorValues,
  photos: number,
  minPhotos: number,
): Validation[][] {
  const basic: Validation[] = [];
  const details: Validation[] = [];
  if (!values.propertyType)
    basic.push({ field: 'propertyType', message: 'Выберите тип объекта.' });
  if (values.title.trim().length < 5)
    basic.push({ field: 'title', message: 'Введите заголовок от 5 символов.' });
  if (values.address.trim().length < 5)
    basic.push({ field: 'address', message: 'Укажите адрес объекта.' });

  if (values.propertyType === 'apartment' && !values.rooms)
    details.push({
      field: 'rooms',
      message: 'Укажите число комнат или выберите студию.',
    });
  const area = parseAmount(values.area);
  if (!(area > 0) || !Number.isFinite(area))
    details.push({ field: 'area', message: 'Введите площадь больше нуля.' });
  const price = parseAmount(values.price);
  if (!Number.isSafeInteger(price) || price <= 0)
    details.push({
      field: 'price',
      message: 'Укажите цену в рублях целым числом больше нуля.',
    });
  if (values.description.trim().length < 15)
    details.push({
      field: 'description',
      message: 'Добавьте описание от 15 символов.',
    });

  return [
    basic,
    photos < minPhotos
      ? [
          {
            field: 'photos',
            message: `Для отправки нужно минимум ${minPhotos} фото.`,
          },
        ]
      : [],
    details,
    [],
  ];
}

function Field({
  id,
  label,
  error,
  action,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="tw:grid tw:min-w-0 tw:gap-1.5">
      <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2">
        <label htmlFor={id} className="tw:text-sm tw:font-semibold">
          {label}
        </label>
        {action}
      </div>
      {children}
      {error && (
        <p
          id={`${id}-error`}
          className="tw:m-0 tw:text-xs tw:font-medium tw:text-premium-danger"
        >
          {error}
        </p>
      )}
    </div>
  );
}

export default function ListingEditor({
  initialValues,
  initialPhotos = [],
  initialStep = 0,
  mode = 'create',
  minPhotosForPublication = 5,
  onSaveDraft,
  onPublish,
}: ListingEditorProps) {
  const [values, setValues] = useState<ListingEditorValues>(() => ({
    ...emptyValues,
    ...initialValues,
  }));
  const [files, setFiles] = useState<File[]>([]);
  const [storedPhotos, setStoredPhotos] = useState<StoredUploaderPhoto[]>(
    () => [...initialPhotos],
  );
  const [localCover, setLocalCover] = useState<string>();
  const [step, setStep] = useState(initialStep);
  const [furthest, setFurthest] = useState(initialStep);
  const [touchedSteps, setTouchedSteps] = useState<
    ReadonlySet<ListingEditorStep>
  >(() => new Set());
  const [touchedFields, setTouchedFields] = useState<ReadonlySet<FieldName>>(
    () => new Set(),
  );
  const [descriptionStatus, setDescriptionStatus] =
    useState<keyof typeof descriptionMessages>('idle');
  const [operation, setOperation] = useState<'save' | 'publish' | null>(null);
  const [published, setPublished] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'notice' | 'error';
    text: string;
  }>();
  const saving = useRef(false);
  const descriptionTimer = useRef<number | null>(null);
  const descriptionField = useRef<HTMLTextAreaElement>(null);
  const previousSuggestion = useRef<{ facts: string; result: string } | null>(
    null,
  );
  const coverFile = useRef<File | undefined>(undefined);
  const coverUrl = useRef<string | undefined>(undefined);
  const focusOnStep = useRef<FieldName | 'heading' | null>(null);
  const editorId = useId();
  const reducedMotion = useReducedMotion();
  const headingRefs = useRef<
    Partial<Record<ListingEditorStep, HTMLHeadingElement | null>>
  >({});

  const photoCount = files.length + storedPhotos.length;
  const photoMinimum = Number.isSafeInteger(minPhotosForPublication)
    ? Math.min(21, Math.max(0, minPhotosForPublication))
    : 5;
  const validation = validate(values, photoCount, photoMinimum);
  const isGeneratingDescription = descriptionStatus === 'loading';
  const fields = new Map(
    stepNumbers
      .flatMap((index) =>
        (validation[index] ?? []).filter(({ field }) => {
          if (field === 'description' && isGeneratingDescription) return false;
          return touchedSteps.has(index) || touchedFields.has(field);
        }),
      )
      .map(({ field, message }) => [field, message]),
  );
  const disabled = operation !== null || published;
  const actionsDisabled = disabled || isGeneratingDescription;
  const visibleCover = storedPhotos[0]?.url ?? localCover;
  const offerPrice = parseAmount(values.price);
  const offerArea = parseAmount(values.area);
  const rooms = values.propertyType === 'apartment' ? values.rooms : '';
  const editMode = mode === 'edit';

  useEffect(
    () => () => {
      if (coverUrl.current) URL.revokeObjectURL(coverUrl.current);
      if (descriptionTimer.current !== null)
        window.clearTimeout(descriptionTimer.current);
    },
    [],
  );

  useEffect(() => {
    const target = focusOnStep.current;
    if (!target) return;
    focusOnStep.current = null;
    const field =
      target === 'heading'
        ? null
        : document.getElementById(`${editorId}-${target}`);
    (field ?? headingRefs.current[step])?.focus();
  }, [editorId, step]);

  function update<K extends keyof ListingEditorValues>(
    name: K,
    value: ListingEditorValues[K],
  ) {
    if (saving.current || published) return;
    if (name === 'description') {
      if (descriptionTimer.current !== null) return;
      setDescriptionStatus('idle');
    }
    setValues((current) => ({ ...current, [name]: value }));
    setFeedback(undefined);
  }

  function generateDescription() {
    if (saving.current || published || descriptionTimer.current !== null)
      return;
    const previous = previousSuggestion.current;
    const facts =
      previous?.result === values.description
        ? previous.facts
        : values.description;
    const suggestion = suggestListingDescription({
      facts,
      deal: values.deal,
      propertyType: values.propertyType,
      area: offerArea,
    });
    if (!suggestion) {
      setDescriptionStatus('empty');
      descriptionField.current?.focus();
      return;
    }
    setDescriptionStatus('loading');
    setFeedback(undefined);
    descriptionTimer.current = window.setTimeout(() => {
      descriptionTimer.current = null;
      previousSuggestion.current = { facts, result: suggestion };
      update('description', suggestion);
      setDescriptionStatus('done');
    }, 950);
  }

  function updateFiles(next: File[]) {
    setFiles(next);
    setFeedback(undefined);
    const first = next[0];
    if (first === coverFile.current) return;
    if (coverUrl.current) URL.revokeObjectURL(coverUrl.current);
    coverFile.current = first;
    coverUrl.current = first ? URL.createObjectURL(first) : undefined;
    setLocalCover(coverUrl.current);
  }

  function moveTo(
    target: ListingEditorStep,
    focus: FieldName | 'heading' = 'heading',
  ) {
    if (target === step) {
      const field =
        focus === 'heading'
          ? null
          : document.getElementById(`${editorId}-${focus}`);
      (field ?? headingRefs.current[target])?.focus();
      return;
    }
    focusOnStep.current = focus;
    setFurthest((current) => (current > target ? current : target));
    setStep(target);
  }

  function fieldId(name: FieldName) {
    return `${editorId}-${name}`;
  }
  function markTouched(name: FieldName) {
    setTouchedFields((current) =>
      current.has(name) ? current : new Set([...current, name]),
    );
  }
  function inputState(name: FieldName) {
    return {
      id: fieldId(name),
      className: control,
      'aria-invalid': fields.has(name) || undefined,
      'aria-describedby': fields.has(name)
        ? `${fieldId(name)}-error`
        : undefined,
      onBlur: () => markTouched(name),
    };
  }

  function showIssue(stage: ListingEditorStep, issue: Validation) {
    setTouchedSteps((current) => new Set([...current, stage]));
    setFeedback({ type: 'error', text: issue.message });
    moveTo(stage, issue.field);
  }

  async function save(kind: 'save' | 'publish') {
    const callback = kind === 'save' ? onSaveDraft : onPublish;
    if (
      !callback ||
      saving.current ||
      published ||
      descriptionTimer.current !== null
    )
      return;
    saving.current = true;
    setOperation(kind);
    setFeedback(undefined);
    try {
      await callback({
        values: { ...values },
        files: [...files],
        existingPhotos: [...storedPhotos],
        step,
      });
      if (kind === 'publish') setPublished(true);
      setFeedback({
        type: 'notice',
        text:
          kind === 'save'
            ? 'Черновик сохранён.'
            : editMode
              ? 'Изменения сохранены.'
              : 'Объявление отправлено на модерацию.',
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        text:
          error instanceof Error && error.message
            ? error.message
            : 'Не удалось сохранить. Попробуйте ещё раз.',
      });
    } finally {
      saving.current = false;
      setOperation(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (actionsDisabled) return;
    setFeedback(undefined);
    const issue = validation[step]?.[0];
    // Photos can be added later. Publication rechecks every field and the minimum photo count.
    if (step !== 1 && issue) return showIssue(step, issue);
    if (step < 3) return moveTo(stepNumbers[step + 1]!);
    for (const stage of stepNumbers) {
      const blocking = validation[stage]?.[0];
      if (blocking) return showIssue(stage, blocking);
    }
    void save('publish');
  }

  const panes = [
    <>
      <div className="tw:grid tw:gap-1.5">
        <label
          htmlFor={`${editorId}-deal`}
          className="tw:text-sm tw:font-semibold"
        >
          Вид сделки
        </label>
        <select
          id={`${editorId}-deal`}
          className={control}
          value={values.deal}
          onChange={(event) =>
            update('deal', event.target.value as ListingEditorValues['deal'])
          }
        >
          {deals.map((deal) => (
            <option key={deal} value={deal}>
              {dealLabel(deal)}
            </option>
          ))}
        </select>
      </div>
      <Field
        id={fieldId('propertyType')}
        label="Тип объекта"
        error={fields.get('propertyType')}
      >
        <select
          {...inputState('propertyType')}
          value={values.propertyType}
          required
          onChange={(event) =>
            update(
              'propertyType',
              event.target.value as ListingEditorValues['propertyType'],
            )
          }
        >
          <option value="">Выберите тип объекта</option>
          {Object.entries(propertyTypes).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field
        id={fieldId('title')}
        label="Заголовок"
        error={fields.get('title')}
      >
        <input
          {...inputState('title')}
          value={values.title}
          required
          maxLength={titleLimit}
          placeholder="Например, двушка рядом с парком"
          onChange={(event) => update('title', event.target.value)}
        />
      </Field>
      <Field
        id={fieldId('address')}
        label="Адрес"
        error={fields.get('address')}
      >
        <input
          {...inputState('address')}
          value={values.address}
          required
          maxLength={300}
          autoComplete="street-address"
          placeholder="Город, улица и номер дома"
          onChange={(event) => update('address', event.target.value)}
        />
      </Field>
    </>,
    <>
      <PhotoUploader
        disabled={disabled}
        existingPhotos={storedPhotos}
        onChange={updateFiles}
        onRemoveExisting={(id) => {
          setStoredPhotos((current) =>
            current.filter((photo) => photo.id !== id),
          );
          setFeedback(undefined);
        }}
      />
      {photoMinimum > 0 && (
        <p
          id={fieldId('photos')}
          tabIndex={-1}
          className="tw:m-0 tw:text-sm tw:text-premium-muted"
        >
          Для отправки на модерацию нужно минимум {photoMinimum} фото.
        </p>
      )}
    </>,
    <>
      {values.propertyType === 'apartment' && (
        <Field
          id={fieldId('rooms')}
          label="Комнаты"
          error={fields.get('rooms')}
        >
          <select
            {...inputState('rooms')}
            required
            value={values.rooms}
            onChange={(event) => update('rooms', event.target.value)}
          >
            <option value="">Выберите число комнат</option>
            <option value="studio">Студия</option>
            {[1, 2, 3, 4, 5].map((room) => (
              <option key={room} value={room}>
                {room}
              </option>
            ))}
            <option value="6+">6 и больше</option>
          </select>
        </Field>
      )}
      <div className="tw:grid tw:gap-4 tw:sm:grid-cols-2">
        <Field
          id={fieldId('area')}
          label="Общая площадь, м²"
          error={fields.get('area')}
        >
          <input
            {...inputState('area')}
            required
            inputMode="decimal"
            value={values.area}
            placeholder="62,5"
            maxLength={12}
            onChange={(event) => update('area', event.target.value)}
          />
        </Field>
        <Field
          id={fieldId('price')}
          label="Цена, ₽"
          error={fields.get('price')}
        >
          <input
            {...inputState('price')}
            required
            inputMode="numeric"
            value={values.price}
            placeholder="12 500 000"
            maxLength={20}
            onChange={(event) => update('price', event.target.value)}
          />
        </Field>
      </div>
      <Field
        id={fieldId('description')}
        label="Описание"
        error={fields.get('description')}
        action={
          <button
            type="button"
            className={suggestionButton}
            aria-controls={fieldId('description')}
            aria-disabled={isGeneratingDescription || undefined}
            onClick={generateDescription}
          >
            {isGeneratingDescription ? (
              <LoaderCircle
                size={17}
                aria-hidden="true"
                className="tw:motion-safe:animate-spin"
              />
            ) : (
              <Sparkles size={17} aria-hidden="true" />
            )}
            {isGeneratingDescription
              ? descriptionMessages.loading
              : 'Сгенерировать ИИ'}
          </button>
        }
      >
        <textarea
          {...inputState('description')}
          ref={descriptionField}
          required
          readOnly={isGeneratingDescription}
          value={values.description}
          rows={7}
          maxLength={descriptionLimit}
          placeholder="Расскажите об объекте"
          onChange={(event) => update('description', event.target.value)}
        />
        <p
          role="status"
          className={
            descriptionStatus === 'idle' || isGeneratingDescription
              ? 'tw:sr-only'
              : 'tw:m-0 tw:text-sm tw:text-premium-indigo'
          }
        >
          {descriptionMessages[descriptionStatus]}
        </p>
      </Field>
    </>,
    <ul
      className="tw:m-0 tw:grid tw:list-none tw:gap-2.5 tw:p-0"
      aria-label="Готовность объявления"
    >
      {stepNumbers.slice(0, 3).map((stage) => {
        const complete = !validation[stage]?.length;
        return (
          <li
            key={stage}
            className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2 tw:rounded-premium-control tw:border tw:border-premium-border tw:bg-premium-canvas tw:px-3.5 tw:py-2"
          >
            <span className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:font-semibold">
              {complete ? (
                <Check
                  size={17}
                  className="tw:text-premium-accent"
                  aria-label="Готово"
                />
              ) : (
                <PencilLine
                  size={17}
                  className="tw:text-premium-muted"
                  aria-label="Требует внимания"
                />
              )}
              {steps[stage]}
            </span>
            <button
              type="button"
              className={`${secondary} tw:min-h-10 tw:px-3`}
              disabled={disabled}
              onClick={() => moveTo(stage)}
            >
              Изменить<span className="tw:sr-only"> · {steps[stage]}</span>
            </button>
          </li>
        );
      })}
    </ul>,
  ];

  return (
    <section
      aria-labelledby={`${editorId}-editor-heading`}
      data-listing-editor
      className="tw:mx-auto tw:w-full tw:max-w-7xl tw:rounded-premium-panel tw:bg-premium-canvas tw:p-3 tw:font-sans tw:text-premium-ink tw:[--raui-editor-accent:var(--cabinet-accent)] tw:[--raui-editor-border:var(--cabinet-line)] tw:[--raui-editor-canvas:var(--cabinet-canvas)] tw:[--raui-editor-hover:var(--cabinet-action-hover)] tw:[--raui-editor-indigo:var(--cabinet-navy)] tw:[--raui-editor-tint:var(--cabinet-tint)] tw:[--raui-focus:var(--cabinet-focus)] tw:sm:p-6 tw:lg:p-8"
    >
      <header className="tw:mb-5 tw:flex tw:flex-wrap tw:items-start tw:justify-between tw:gap-3 tw:border-0 tw:bg-transparent tw:p-0 tw:sm:mb-7">
        <div>
          <h1
            id={`${editorId}-editor-heading`}
            className="tw:m-0 tw:text-[clamp(1.7rem,3.8vw,2.7rem)] tw:leading-tight tw:font-semibold tw:tracking-[-0.05em]"
          >
            Редактор объявления
          </h1>
          <p className="tw:mt-1.5 tw:mb-0 tw:text-sm tw:text-premium-muted">
            {editMode
              ? 'Измените объявление и проверьте карточку.'
              : 'Заполните объявление и проверьте, как его увидят пользователи.'}
          </p>
        </div>
        {onSaveDraft && (
          <button
            className={secondary}
            type="button"
            onClick={() => void save('save')}
            disabled={actionsDisabled}
          >
            {operation === 'save' ? 'Сохраняем…' : 'Сохранить черновик'}
          </button>
        )}
      </header>

      <nav
        aria-label="Шаги редактирования"
        className="tw:mb-4 tw:rounded-premium-panel tw:border tw:border-premium-border tw:bg-premium-surface tw:p-3 tw:shadow-soft tw:sm:mb-6 tw:sm:p-4"
      >
        <ol className="tw:m-0 tw:grid tw:list-none tw:grid-cols-2 tw:gap-2 tw:p-0 tw:sm:grid-cols-4">
          {stepNumbers.map((index) => {
            const active = step === index;
            const complete =
              (published || (!active && furthest > index)) &&
              !validation[index]?.length;
            return (
              <li key={index} className="tw:min-w-0">
                <button
                  type="button"
                  disabled={actionsDisabled || index > furthest}
                  aria-current={active ? 'step' : undefined}
                  onClick={() => moveTo(index)}
                  className={`tw:flex tw:min-h-12 tw:w-full tw:items-center tw:justify-start tw:gap-2 tw:rounded-premium-control tw:border-0 tw:px-2 tw:py-1.5 tw:text-left tw:text-xs tw:font-semibold tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-premium-accent tw:sm:gap-3 tw:sm:px-3 tw:sm:text-sm ${active ? 'tw:bg-premium-tint tw:text-premium-indigo' : complete ? 'tw:bg-transparent tw:text-premium-ink tw:hover:bg-premium-canvas' : 'tw:bg-transparent tw:text-premium-muted'}`}
                >
                  <span
                    aria-hidden="true"
                    className={`tw:grid tw:size-7 tw:shrink-0 tw:place-items-center tw:rounded-full tw:text-xs tw:tabular-nums ${active ? 'tw:bg-premium-accent tw:text-white' : complete ? 'tw:bg-premium-tint tw:text-premium-indigo' : 'tw:bg-premium-canvas tw:text-premium-muted'}`}
                  >
                    {complete ? (
                      <Check size={15} strokeWidth={2.25} />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span>{steps[index]}</span>
                  {complete && <span className="tw:sr-only">, завершён</span>}
                </button>
              </li>
            );
          })}
        </ol>
        <div
          role="progressbar"
          aria-label="Текущий шаг редактора"
          aria-valuemin={1}
          aria-valuemax={4}
          aria-valuenow={step + 1}
          aria-valuetext={`Шаг ${step + 1} из 4. ${steps[step]}`}
          className="tw:mt-3 tw:h-1 tw:overflow-hidden tw:rounded-full tw:bg-premium-tint"
        >
          <motion.div
            initial={false}
            animate={{ width: `${(step + 1) * 25}%` }}
            transition={{ duration: reducedMotion ? 0 : 0.25 }}
            className="tw:h-full tw:rounded-full tw:bg-premium-accent"
          />
        </div>
      </nav>

      <div className="tw:grid tw:min-w-0 tw:items-start tw:gap-4 tw:lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] tw:lg:gap-6">
        <form
          onSubmit={submit}
          noValidate
          className="tw:min-w-0 tw:rounded-premium-panel tw:border tw:border-premium-border tw:bg-premium-surface tw:p-4 tw:shadow-soft tw:sm:p-6 tw:xl:p-7"
        >
          <fieldset
            disabled={disabled}
            className="tw:m-0 tw:min-w-0 tw:border-0 tw:p-0"
          >
            {stepNumbers.map((index) => (
              // Keep the uploader mounted so moving between steps doesn't discard selected files.
              <div key={index} hidden={step !== index}>
                <motion.section
                  initial={false}
                  animate={{
                    opacity: step === index ? 1 : 0,
                    x: reducedMotion || step === index ? 0 : 8,
                  }}
                  transition={{
                    duration: reducedMotion ? 0 : 0.21,
                    ease: 'easeOut',
                  }}
                  className="tw:grid tw:gap-4"
                >
                  <h2
                    tabIndex={-1}
                    ref={(node) => {
                      headingRefs.current[index] = node;
                    }}
                    className="tw:m-0 tw:text-xl tw:font-semibold tw:tracking-tight"
                  >
                    {index === 0
                      ? 'Об объекте'
                      : index === 1
                        ? 'Медиа'
                        : index === 3
                          ? 'Проверка объявления'
                          : steps[index]}
                  </h2>
                  {panes[index]}
                </motion.section>
              </div>
            ))}
          </fieldset>
          {feedback && (
            <p
              role={feedback.type === 'error' ? 'alert' : 'status'}
              className={`tw:mb-0 tw:mt-4 tw:text-sm ${feedback.type === 'error' ? 'tw:text-premium-danger' : 'tw:text-premium-indigo'}`}
            >
              {feedback.text}
            </p>
          )}
          <div className="tw:mt-5 tw:flex tw:flex-wrap tw:justify-end tw:gap-2.5 tw:border-t tw:border-premium-border tw:pt-4">
            {step > 0 && (
              <button
                type="button"
                className={secondary}
                disabled={actionsDisabled}
                onClick={() => {
                  setFeedback(undefined);
                  moveTo(stepNumbers[step - 1]!);
                }}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Назад
              </button>
            )}
            <button
              type="submit"
              className={primary}
              disabled={actionsDisabled}
            >
              {step < 3 ? (
                <>
                  Далее
                  <ArrowRight size={16} aria-hidden="true" />
                </>
              ) : operation === 'publish' ? (
                'Отправляем…'
              ) : editMode ? (
                'Сохранить изменения'
              ) : (
                'Отправить на модерацию'
              )}
            </button>
          </div>
        </form>

        <aside
          aria-labelledby={`${editorId}-preview`}
          className="tw:min-w-0 tw:rounded-premium-panel tw:border tw:border-premium-border tw:bg-premium-surface tw:p-4 tw:shadow-soft tw:sm:p-5 tw:lg:sticky tw:lg:top-5"
        >
          <div className="tw:mb-3 tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2">
            <h2
              id={`${editorId}-preview`}
              className="tw:m-0 tw:text-lg tw:font-semibold tw:tracking-tight"
            >
              Предпросмотр
            </h2>
            <span className="tw:inline-flex tw:items-center tw:gap-1.5 tw:rounded-full tw:bg-premium-tint tw:px-2.5 tw:py-1 tw:text-xs tw:font-medium tw:text-premium-indigo">
              <PencilLine size={14} aria-hidden="true" />
              Текст можно изменить
            </span>
          </div>
          <article className="tw:overflow-hidden tw:rounded-premium-card tw:border tw:border-premium-border tw:bg-premium-surface tw:p-0">
            <div className="tw:relative tw:grid tw:aspect-16/9 tw:place-items-center tw:overflow-hidden tw:bg-premium-tint">
              {visibleCover ? (
                <img
                  src={visibleCover}
                  alt="Обложка объявления"
                  className="tw:block tw:size-full tw:object-cover"
                />
              ) : (
                <div className="tw:grid tw:justify-items-center tw:gap-2 tw:text-premium-indigo">
                  <ImageIcon size={28} strokeWidth={1.6} aria-hidden="true" />
                  <span className="tw:text-xs">Здесь появится обложка</span>
                </div>
              )}
              <span className="tw:absolute tw:left-3 tw:top-3 tw:rounded-full tw:bg-premium-surface tw:px-3 tw:py-1.5 tw:text-xs tw:font-semibold tw:text-premium-indigo">
                {values.propertyType
                  ? propertyTypes[values.propertyType]
                  : 'Объект'}{' '}
                · {dealLabel(values.deal)}
              </span>
            </div>
            <div className="tw:grid tw:gap-2.5 tw:p-4 tw:sm:p-5">
              <ListingInlineEdit
                label="заголовок"
                value={values.title}
                placeholder="Добавьте заголовок"
                maxLength={titleLimit}
                disabled={disabled}
                onChange={(value) => update('title', value)}
                onTouched={() => markTouched('title')}
                className="tw:text-lg tw:font-semibold tw:tracking-tight tw:sm:text-xl"
              />
              <ListingInlineEdit
                label="цена"
                editLabel="Редактировать цену"
                value={values.price}
                placeholder="Укажите цену"
                maxLength={20}
                inputMode="numeric"
                disabled={disabled}
                onChange={(value) => update('price', value)}
                onTouched={() => markTouched('price')}
                {...(Number.isSafeInteger(offerPrice) &&
                  offerPrice > 0 && {
                    displayValue: formatListingPrice(offerPrice, values.deal),
                  })}
                className="tw:text-xl tw:font-semibold tw:text-premium-indigo tw:tabular-nums"
              />
              <p className="tw:m-0 tw:flex tw:items-start tw:gap-1.5 tw:break-words tw:text-sm tw:text-premium-muted">
                <MapPin
                  size={16}
                  className="tw:mt-0.5 tw:shrink-0"
                  aria-hidden="true"
                />
                {values.address || 'Адрес пока не указан'}
              </p>
              {(rooms || offerArea > 0) && (
                <p className="tw:m-0 tw:flex tw:flex-wrap tw:gap-x-3 tw:text-xs tw:font-medium tw:text-premium-muted">
                  {rooms && (
                    <span>
                      {rooms === 'studio' ? 'Студия' : `${rooms} комн.`}
                    </span>
                  )}
                  {offerArea > 0 && (
                    <span>{offerArea.toLocaleString('ru-RU')} м²</span>
                  )}
                </p>
              )}
              <ListingInlineEdit
                label="описание"
                value={values.description}
                placeholder="Расскажите об объекте"
                maxLength={descriptionLimit}
                multiline
                disabled={actionsDisabled}
                onChange={(value) => update('description', value)}
                onTouched={() => markTouched('description')}
                className="tw:text-sm tw:leading-relaxed"
              />
            </div>
          </article>
        </aside>
      </div>
    </section>
  );
}
