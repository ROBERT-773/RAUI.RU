'use client';

import { Button } from '@raui/ui';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { api, ApiError } from '../lib/client';
import NewDeveloperStructure, {
  BuildingCompletionFields,
  buildingCompletionLabels,
  readBuildingCompletion,
  type BuildingCompletionStatus,
  type StructureTarget,
} from './new-developer-structure';
import DeveloperFloorBoard from './developer-floor-board';

type Named = { id: string; name: string };
type BuildingCompletion = {
  id: string;
  completion_date: string | null;
  completion_status: BuildingCompletionStatus | null;
  version: number;
};
type Building = Named & {
  complex_id: string | null;
} & Partial<BuildingCompletion>;
type ProjectAction =
  StructureTarget | { kind: 'buildingCompletion'; id: string };
type Section = Named & { building_id: string };
type Floor = { id: string; section_id: string; number: number };
export type DeveloperHierarchy = {
  complexes: Named[];
  buildings: Building[];
  sections: Section[];
  floors: Floor[];
  units: {
    id: string;
    building_id: string | null;
    floor_id: string | null;
    unit_number: string | null;
    offers: {
      id: string;
      price: string | number | null;
      status: string;
      dealType: 'sale' | 'long_rent' | 'short_rent';
    }[];
  }[];
};

function BuildingCompletionEditor({
  building,
  onCancel,
  onReload,
  onSaved,
}: {
  building: Building & { version: number };
  onCancel: () => void;
  onReload: () => void;
  onSaved: (result: BuildingCompletion) => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const writing = useRef(false);
  const attempt = useRef<{ signature: string; key: string }>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  useEffect(() => {
    form.current?.querySelector('input')?.focus();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (writing.current || conflict) return;
    const body = {
      version: building.version,
      ...readBuildingCompletion(new FormData(event.currentTarget)),
    };
    const signature = JSON.stringify(body);
    if (attempt.current?.signature !== signature)
      attempt.current = { signature, key: crypto.randomUUID() };
    writing.current = true;
    setBusy(true);
    setError('');
    try {
      onSaved(
        await api<BuildingCompletion>(
          'v1/structures/buildings/' + encodeURIComponent(building.id),
          'PATCH',
          body,
          { idempotencyKey: attempt.current.key, requireSession: true },
        ),
      );
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        setConflict(true);
        setError(
          'Данные корпуса изменились. Загрузите текущую версию, чтобы продолжить.',
        );
      } else {
        setError(
          failure instanceof ApiError && failure.status === 403
            ? 'Нет права изменять этот корпус.'
            : 'Не удалось сохранить данные корпуса. Повторите попытку.',
        );
      }
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  const label = 'Срок и статус сдачи · ' + building.name;
  return (
    <form
      ref={form}
      aria-label={label}
      onSubmit={(event) => void submit(event)}
    >
      <fieldset disabled={busy}>
        <legend>{label}</legend>
        <BuildingCompletionFields
          date={building.completion_date}
          status={building.completion_status}
        />
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          {conflict ? (
            <Button onClick={onReload}>Загрузить текущую версию</Button>
          ) : (
            <Button type="submit" className="primary">
              {busy ? 'Сохраняем…' : 'Сохранить срок и статус'}
            </Button>
          )}
          <Button onClick={onCancel}>Отмена</Button>
        </div>
      </fieldset>
    </form>
  );
}

function ProjectHierarchy({
  complexes,
  buildings,
  sections,
  floors,
  creationAction,
  completionAction,
}: DeveloperHierarchy & {
  creationAction: (target: StructureTarget) => ReactNode;
  completionAction: (building: Building) => ReactNode;
}) {
  if (
    !complexes.length &&
    !buildings.length &&
    !sections.length &&
    !floors.length
  ) {
    return <p>У организации пока нет жилых комплексов и корпусов.</p>;
  }

  function sectionList(items: Section[]) {
    if (!items.length) return null;
    return (
      <ul aria-label="Секции">
        {items.map((section) => {
          const numbers = floors
            .filter((floor) => floor.section_id === section.id)
            .map((floor) => floor.number)
            .sort((a, b) => a - b);
          return (
            <li key={section.id}>
              Секция · <strong>{section.name}</strong>
              {creationAction({ kind: 'floor', parent: section })}
              {numbers.length > 0 && <p>Этажи: {numbers.join(', ')}</p>}
            </li>
          );
        })}
      </ul>
    );
  }

  function buildingList(items: Building[]) {
    if (!items.length) return null;
    return (
      <ul aria-label="Корпуса">
        {items.map((building) => (
          <li key={building.id}>
            Корпус · <strong>{building.name}</strong>
            <p>
              {building.completion_status
                ? buildingCompletionLabels[building.completion_status]
                : 'Статус сдачи не указан'}
              {building.completion_date &&
                ' · Плановая дата сдачи ' +
                  building.completion_date
                    .slice(0, 10)
                    .split('-')
                    .reverse()
                    .join('.')}
            </p>
            {completionAction(building)}
            {creationAction({ kind: 'section', parent: building })}
            {sectionList(
              sections.filter((section) => section.building_id === building.id),
            )}
          </li>
        ))}
      </ul>
    );
  }

  const withoutComplex = buildings.filter((building) => !building.complex_id);
  const otherComplexes = buildings.filter(
    (building) =>
      building.complex_id &&
      !complexes.some(({ id }) => id === building.complex_id),
  );
  const otherBuildings = sections.filter(
    (section) => !buildings.some(({ id }) => id === section.building_id),
  );
  const otherSections = floors.filter(
    (floor) => !sections.some(({ id }) => id === floor.section_id),
  );
  return (
    <>
      {[complexes, buildings, sections, floors].some(
        (rows) => rows.length === 100,
      ) && <p>Список показывает до 100 записей каждого типа.</p>}
      {complexes.length > 0 && (
        <>
          <h4>Жилые комплексы</h4>
          <ul>
            {complexes.map((complex) => (
              <li key={complex.id}>
                <strong>{complex.name}</strong>
                {creationAction({ kind: 'building', parent: complex })}
                {buildingList(
                  buildings.filter(
                    (building) => building.complex_id === complex.id,
                  ),
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {withoutComplex.length > 0 && (
        <>
          <h4>Корпуса без ЖК</h4>
          {buildingList(withoutComplex)}
        </>
      )}
      {otherComplexes.length > 0 && (
        <>
          <h4>Корпуса ЖК за пределами выборки</h4>
          {buildingList(otherComplexes)}
        </>
      )}
      {otherBuildings.length > 0 && (
        <>
          <h4>Секции корпусов за пределами выборки</h4>
          {sectionList(otherBuildings)}
        </>
      )}
      {otherSections.length > 0 && (
        <>
          <h4>Этажи секций за пределами выборки</h4>
          <ul>
            {otherSections.map((floor) => (
              <li key={floor.id}>Этаж {floor.number}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function OrganizationProjects({
  organizationId,
  canCreate,
}: {
  organizationId: string;
  canCreate: boolean;
}) {
  const [hierarchy, setHierarchy] = useState<DeveloperHierarchy>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [target, setTarget] = useState<ProjectAction | null>(null);
  const [notice, setNotice] = useState('');
  function creationAction(option: StructureTarget) {
    if (!canCreate) return null;
    const open =
      target?.kind === option.kind &&
      (target.kind === 'complex' ||
        (option.kind !== 'complex' && target.parent.id === option.parent.id));
    if (open)
      return (
        <NewDeveloperStructure
          organizationId={organizationId}
          target={option}
          onCancel={() => setTarget(null)}
          onCreated={(message) => {
            setTarget(null);
            setNotice(message);
            reload();
          }}
        />
      );
    const label = {
      complex: 'Добавить ЖК',
      building: 'Добавить корпус',
      section: 'Добавить секцию',
      floor: 'Добавить этаж',
    }[option.kind];
    return (
      <Button
        disabled={target !== null}
        aria-label={
          option.kind === 'complex' ? label : label + ' · ' + option.parent.name
        }
        onClick={() => {
          setNotice('');
          setTarget(option);
        }}
      >
        {label}
      </Button>
    );
  }
  function completionAction(building: Building) {
    if (!canCreate || building.version === undefined) return null;
    if (target?.kind === 'buildingCompletion' && target.id === building.id)
      return (
        <BuildingCompletionEditor
          building={{ ...building, version: building.version }}
          onCancel={() => setTarget(null)}
          onReload={() => {
            setTarget(null);
            reload();
          }}
          onSaved={(result) => {
            setHierarchy(
              (current) =>
                current && {
                  ...current,
                  buildings: current.buildings.map((row) =>
                    row.id === building.id ? { ...row, ...result } : row,
                  ),
                },
            );
            setTarget(null);
            setNotice('Срок и статус сдачи корпуса сохранены.');
          }}
        />
      );
    return (
      <Button
        disabled={target !== null}
        aria-label={'Изменить срок и статус сдачи · ' + building.name}
        onClick={() => {
          setNotice('');
          setTarget({ kind: 'buildingCompletion', id: building.id });
        }}
      >
        Изменить срок и статус сдачи
      </Button>
    );
  }
  function reload() {
    setFailed(false);
    setHierarchy(undefined);
    setRevision((value) => value + 1);
  }
  useEffect(() => {
    let active = true;
    api<DeveloperHierarchy>(
      'v1/structures/' + encodeURIComponent(organizationId),
    )
      .then((data) => {
        if (!active) return;
        if (
          ![
            data?.complexes,
            data?.buildings,
            data?.sections,
            data?.floors,
            data?.units,
          ].every(Array.isArray)
        ) {
          setFailed(true);
          return;
        }
        setHierarchy(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [organizationId, revision]);
  return (
    <>
      {notice && <p role="status">{notice}</p>}
      {failed ? (
        <>
          <p role="alert">Не удалось загрузить проекты застройщика.</p>
          <Button onClick={reload}>Повторить загрузку проектов</Button>
        </>
      ) : hierarchy ? (
        <>
          <ProjectHierarchy
            {...hierarchy}
            creationAction={creationAction}
            completionAction={completionAction}
          />
          <DeveloperFloorBoard {...hierarchy} />
          {creationAction({ kind: 'complex' })}
        </>
      ) : (
        <p role="status">Загружаем проекты…</p>
      )}
    </>
  );
}

export default function DeveloperProjects({
  organizationId,
  canCreate,
  expanded = false,
}: {
  organizationId: string;
  canCreate: boolean;
  expanded?: boolean;
}) {
  const [requested, setRequested] = useState(false);
  if (expanded)
    return (
      <OrganizationProjects
        key={organizationId}
        organizationId={organizationId}
        canCreate={canCreate}
      />
    );
  return (
    <details
      onToggle={(event) => {
        if (event.currentTarget.open) setRequested(true);
      }}
    >
      <summary>Проекты застройщика</summary>
      {requested && (
        <OrganizationProjects
          key={organizationId}
          organizationId={organizationId}
          canCreate={canCreate}
        />
      )}
    </details>
  );
}
