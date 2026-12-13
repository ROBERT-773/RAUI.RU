import { Button } from '@raui/ui';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/client';

export type StructureTarget =
  | { kind: 'complex' }
  | {
      kind: 'building' | 'section' | 'floor';
      parent: { id: string; name: string };
    };

export const buildingCompletionLabels = {
  under_construction: 'Строится',
  completed: 'Сдан',
} as const;
export type BuildingCompletionStatus = keyof typeof buildingCompletionLabels;

export function readBuildingCompletion(fields: FormData) {
  const status = fields.get('completionStatus');
  return {
    completionDate: String(fields.get('completionDate') ?? '') || null,
    completionStatus:
      status === 'under_construction' || status === 'completed' ? status : null,
  };
}

export function BuildingCompletionFields({
  date,
  status,
}: {
  date?: string | null | undefined;
  status?: BuildingCompletionStatus | null | undefined;
}) {
  return (
    <div className="actions">
      <label>
        Плановая дата сдачи
        <input
          name="completionDate"
          type="date"
          defaultValue={date?.slice(0, 10) ?? ''}
        />
      </label>
      <label>
        Статус сдачи
        <select name="completionStatus" defaultValue={status ?? ''}>
          <option value="">Не указан</option>
          {Object.entries(buildingCompletionLabels).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

const forms = {
  complex: {
    title: 'Новый жилой комплекс',
    create: 'Создать ЖК',
    endpoint: 'complexes',
  },
  building: {
    title: 'Новый корпус',
    create: 'Создать корпус',
    endpoint: 'buildings',
  },
  section: {
    title: 'Новая секция',
    create: 'Создать секцию',
    endpoint: 'sections',
  },
  floor: { title: 'Новый этаж', create: 'Создать этаж', endpoint: 'floors' },
};

function structureInput(
  fields: FormData,
  target: StructureTarget,
  organizationId: string,
) {
  const read = (field: string) => String(fields.get(field) ?? '').trim();
  if (target.kind === 'floor') {
    const raw = read('number'),
      number = Number(raw);
    if (!raw || !Number.isInteger(number) || number < -10 || number > 200)
      return { error: 'Укажите целый номер этажа от −10 до 200.' };
    return {
      body: { sectionId: target.parent.id, number },
      notice: 'Этаж ' + number + ' добавлен.',
    };
  }
  const name = read('name');
  if (!name || name.length > (target.kind === 'section' ? 100 : 200))
    return { error: 'Проверьте название.' };
  if (target.kind === 'section')
    return {
      body: { buildingId: target.parent.id, name },
      notice: 'Секция «' + name + '» добавлена.',
    };
  const locality = read('locality'),
    formatted = read('formatted');
  if (
    !locality ||
    locality.length > 100 ||
    formatted.length < 3 ||
    formatted.length > 500
  )
    return {
      error: 'Введите населённый пункт и адрес длиной от трёх символов.',
    };
  const rawLatitude = read('latitude'),
    rawLongitude = read('longitude');
  const latitude = Number(rawLatitude),
    longitude = Number(rawLongitude);
  if (
    !rawLatitude ||
    !rawLongitude ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return { error: 'Укажите широту от −90 до 90 и долготу от −180 до 180.' };
  const body = {
    organizationId,
    name,
    address: { locality, formatted, latitude, longitude },
  };
  const { completionDate, completionStatus } = readBuildingCompletion(fields);
  return target.kind === 'complex'
    ? { body, notice: 'ЖК «' + name + '» создан.' }
    : {
        body: {
          ...body,
          complexId: target.parent.id,
          ...(completionDate && { completionDate }),
          ...(completionStatus && { completionStatus }),
        },
        notice: 'Корпус «' + name + '» добавлен.',
      };
}

export default function NewDeveloperStructure({
  organizationId,
  target,
  onCancel,
  onCreated,
}: {
  organizationId: string;
  target: StructureTarget;
  onCancel: () => void;
  onCreated: (notice: string) => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const writing = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const { title, create, endpoint } = forms[target.kind];
  const addressed = target.kind === 'complex' || target.kind === 'building';
  useEffect(() => {
    form.current?.querySelector('input')?.focus();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (writing.current) return;
    const input = structureInput(
      new FormData(event.currentTarget),
      target,
      organizationId,
    );
    if (input.error !== undefined) {
      setError(input.error);
      return;
    }
    const signature = JSON.stringify(input.body);
    if (attempt.current?.signature !== signature)
      attempt.current = { signature, key: crypto.randomUUID() };
    writing.current = true;
    setBusy(true);
    setError('');
    try {
      await api('v1/structures/' + endpoint, 'POST', input.body, {
        idempotencyKey: attempt.current.key,
        requireSession: true,
      });
      onCreated(input.notice);
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.status === 403
          ? 'Нет права изменять проекты этой организации.'
          : failure instanceof ApiError && failure.status === 401
            ? failure.message
            : 'Не удалось подтвердить создание. Повторите попытку.',
      );
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  return (
    <form
      ref={form}
      aria-label={title}
      onSubmit={(event) => void submit(event)}
    >
      <fieldset disabled={busy}>
        <legend>
          {title}
          {target.kind !== 'complex' && ' · ' + target.parent.name}
        </legend>
        {target.kind === 'floor' ? (
          <label>
            Номер этажа
            <input
              name="number"
              type="number"
              min={-10}
              max={200}
              step={1}
              required
            />
          </label>
        ) : (
          <label>
            {target.kind === 'complex'
              ? 'Название ЖК'
              : target.kind === 'building'
                ? 'Название корпуса'
                : 'Название секции'}
            <input
              name="name"
              maxLength={target.kind === 'section' ? 100 : 200}
              required
            />
          </label>
        )}
        {addressed && (
          <>
            <label>
              Населённый пункт
              <input name="locality" maxLength={100} required />
            </label>
            <label>
              {target.kind === 'complex' ? 'Адрес ЖК' : 'Адрес корпуса'}
              <input name="formatted" minLength={3} maxLength={500} required />
            </label>
            <label>
              Широта
              <input
                name="latitude"
                type="number"
                step="any"
                min={-90}
                max={90}
                required
              />
            </label>
            <label>
              Долгота
              <input
                name="longitude"
                type="number"
                step="any"
                min={-180}
                max={180}
                required
              />
            </label>
          </>
        )}
        {target.kind === 'building' && <BuildingCompletionFields />}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <Button type="submit">{busy ? 'Сохраняем…' : create}</Button>
          <Button onClick={onCancel}>Отмена</Button>
        </div>
      </fieldset>
    </form>
  );
}
