import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import AgencyPublicProfiles from './agency-public-profiles';
import { api, ApiError } from '../lib/client';

vi.mock('../lib/client', async (original) => ({
  ...(await original<typeof import('../lib/client')>()),
  api: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const empty = {
  complexes: [],
  buildings: [],
  sections: [],
  floors: [],
  units: [],
};
const tree = {
  ...empty,
  complexes: [{ id: 'complex', name: 'Северный парк' }],
  buildings: [
    {
      id: 'building',
      name: 'Башня А',
      complex_id: 'complex',
      completion_date: '2020-03-31',
      completion_status: null,
      version: 1,
    },
    { id: 'standalone', name: 'Отдельный дом', complex_id: null },
    { id: 'missing', name: 'Корпус вне выборки', complex_id: 'absent' },
  ],
  sections: [{ id: 'section', name: 'Подъезд Б', building_id: 'building' }],
  floors: [
    { id: 'floor2', number: 2, section_id: 'section' },
    { id: 'floor1', number: 0, section_id: 'section' },
  ],
};

function setup(
  respond: (
    path: string,
    method?: string,
    body?: unknown,
    options?: { idempotencyKey?: string },
  ) => unknown,
) {
  vi.mocked(api).mockImplementation(async (path, method, body, options) => {
    if (path === 'v1/organizations')
      return ['one', 'two', 'agency'].map((id) => ({
        id,
        name: id,
        active: true,
        membership_active: true,
        membership_role: 'member',
        kind: id === 'agency' ? 'agency' : 'developer',
      }));
    if (path.endsWith('/members')) return [];
    if (path.endsWith('invitations')) return { items: [], nextCursor: null };
    return respond(path, method, body, options);
  });
}
async function show(canCreateDeveloperProject = false) {
  render(
    <AgencyPublicProfiles
      userId="member"
      canCreate={false}
      kind="developer"
      {...{ canCreateDeveloperProject }}
    />,
  );
  fireEvent.click(await screen.findByText('Проекты застройщика'));
}

test('a company editor link opens the creation form when there is no organization', async () => {
  const previousUrl = window.location.href;
  window.history.replaceState(
    {},
    '',
    '/account?section=company#agency-profile-editor',
  );
  try {
    vi.mocked(api).mockResolvedValue([]);
    render(<AgencyPublicProfiles userId="member" canCreate view="company" />);

    expect(
      await screen.findByRole('textbox', { name: 'Название агентства' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(
      screen.queryByRole('textbox', { name: 'Название агентства' }),
    ).toBeNull();
  } finally {
    window.history.replaceState({}, '', previousUrl);
  }
});

test('the selected developer hierarchy keeps its parent relationships and standalone buildings', async () => {
  setup(() => tree);
  await show();
  const complex = (await screen.findByText('Северный парк')).closest('li')!;
  const tower = within(complex).getByText('Башня А').closest('li')!;
  const section = within(tower).getByText('Подъезд Б').closest('li')!;
  expect(within(section).getByText('Этажи: 0, 2')).toBeTruthy();
  expect(screen.getByText('Отдельный дом')).toBeTruthy();
  expect(screen.getByText('Корпус вне выборки')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Добавить ЖК' })).toBeNull();
});
test('a late response from the first organization never replaces the second developer or an agency', async () => {
  let release!: (value: typeof tree) => void;
  setup((path) =>
    path.endsWith('/one')
      ? new Promise((resolve) => {
          release = resolve;
        })
      : empty,
  );
  await show();
  await screen.findByText('Загружаем проекты…');
  const select = screen.getByRole('combobox', { name: 'Организация' });
  fireEvent.change(select, { target: { value: 'two' } });
  await screen.findByText(
    'У организации пока нет жилых комплексов и корпусов.',
  );
  await act(async () => {
    release(tree);
  });
  expect(screen.queryByText('Северный парк')).toBeNull();
  fireEvent.change(select, { target: { value: 'agency' } });
  expect(screen.queryByText('Проекты застройщика')).toBeNull();
  expect(api).not.toHaveBeenCalledWith('v1/structures/agency');
});
test('a failed load offers a retry and only a successful load can show the empty state', async () => {
  let reads = 0;
  setup(() => {
    if (++reads === 1) throw new Error('Offline');
    return empty;
  });
  await show(true);
  await screen.findByText('Не удалось загрузить проекты застройщика.');
  expect(
    screen.queryByText('У организации пока нет жилых комплексов и корпусов.'),
  ).toBeNull();
  expect(screen.queryByRole('button', { name: 'Добавить ЖК' })).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Повторить загрузку проектов' }),
  );
  await screen.findByText(
    'У организации пока нет жилых комплексов и корпусов.',
  );
});
test('a member can create a complex and retry a lost response with the same idempotency key', async () => {
  const keys: (string | undefined)[] = [];
  const bodies: unknown[] = [];
  let release!: () => void;
  let created = false;
  setup(async (path, method, body, options) => {
    if (path === 'v1/structures/complexes' && method === 'POST') {
      bodies.push(body);
      keys.push(options?.idempotencyKey);
      if (keys.length === 1) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        throw new Error('Offline');
      }
      created = true;
      return { id: 'complex' };
    }
    return created ? tree : empty;
  });
  await show(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Добавить ЖК' }));
  const form = screen.getByRole('form', { name: 'Новый жилой комплекс' });
  function change(label: string, value: string) {
    fireEvent.change(within(form).getByLabelText(label), { target: { value } });
  }
  change('Название ЖК', ' Северный парк ');
  change('Населённый пункт', ' Москва ');
  change('Адрес ЖК', ' Тестовый проезд, 1 ');
  change('Широта', '95');
  change('Долгота', '37.6');
  fireEvent.submit(form);
  expect(bodies).toHaveLength(0);
  expect(within(form).getByRole('alert')).toBeTruthy();
  change('Широта', '55.7');
  fireEvent.submit(form);
  fireEvent.submit(form);
  await waitFor(() => expect(keys).toHaveLength(1));
  await act(async () => {
    release();
  });
  await within(form).findByRole('alert');
  fireEvent.submit(form);
  await screen.findByText('Северный парк');
  expect(keys[0]).toBeTruthy();
  expect(keys).toEqual([keys[0], keys[0]]);
  expect(bodies[1]).toEqual({
    organizationId: 'one',
    name: 'Северный парк',
    address: {
      formatted: 'Тестовый проезд, 1',
      locality: 'Москва',
      latitude: 55.7,
      longitude: 37.6,
    },
  });
  expect(
    screen.queryByRole('form', { name: 'Новый жилой комплекс' }),
  ).toBeNull();
});

test('the floor board keeps offers on their units and distinguishes a floor in another section', async () => {
  setup(() => ({
    ...tree,
    sections: [
      ...tree.sections,
      { id: 'section2', name: 'Подъезд В', building_id: 'building' },
    ],
    floors: [
      ...tree.floors,
      { id: 'other2', number: 2, section_id: 'section2' },
    ],
    units: [
      {
        id: 'unit1',
        building_id: 'building',
        floor_id: 'floor2',
        unit_number: '12',
        offers: [
          { id: 'sale', dealType: 'sale', status: 'published', price: 6250000 },
          {
            id: 'night',
            dealType: 'short_rent',
            status: 'paused',
            price: 3900,
          },
        ],
      },
      {
        id: 'unit2',
        building_id: 'building',
        floor_id: 'floor2',
        unit_number: '13',
        offers: [],
      },
      {
        id: 'unit3',
        building_id: 'building',
        floor_id: 'other2',
        unit_number: '24',
        offers: [
          { id: 'month', dealType: 'long_rent', status: 'draft', price: 42000 },
          { id: 'hidden', dealType: 'sale', status: 'moderation', price: null },
        ],
      },
    ],
  }));
  await show();
  const board = within(
    await screen.findByRole('region', { name: 'Шахматка помещений' }),
  );
  const floor = board.getByRole('combobox', { name: 'Этаж и секция' });
  fireEvent.change(floor, { target: { value: 'floor2' } });
  expect(board.getByRole('status').textContent).toMatch(
    /Помещений в выборке — 2. Объявлений — 2/,
  );
  const firstUnit = board.getByText('Помещение № 12').closest('li')!;
  expect(firstUnit.textContent?.replaceAll(/\s/g, '')).toContain('6250000₽');
  expect(within(firstUnit).getByText('Опубликовано')).toBeTruthy();
  expect(firstUnit.textContent?.replaceAll(/\s/g, '')).toContain('3900₽/сутки');
  const secondUnit = board.getByText('Помещение № 13').closest('li')!;
  expect(within(secondUnit).getByText('Объявлений нет.')).toBeTruthy();
  expect(board.queryByText('Помещение № 24')).toBeNull();
  fireEvent.change(floor, { target: { value: 'other2' } });
  const otherUnit = board.getByText('Помещение № 24').closest('li')!;
  expect(otherUnit.textContent?.replaceAll(/\s/g, '')).toContain('42000₽/мес.');
  expect(within(otherUnit).getByText('Цена не указана')).toBeTruthy();
  expect(board.queryByText('Помещение № 12')).toBeNull();
  fireEvent.change(board.getByRole('combobox', { name: 'Корпус' }), {
    target: { value: 'standalone' },
  });
  expect(board.getByRole('status').textContent).toContain(
    'Помещений в выборке — 0',
  );
});

test('units and their offers remain visible without a known parent, and the 100-unit sample is labelled', async () => {
  setup(() => ({
    ...tree,
    units: [
      {
        id: 'named',
        building_id: null,
        floor_id: null,
        unit_number: 'У1',
        offers: [],
      },
      {
        id: 'outside',
        building_id: 'outside-building',
        floor_id: 'outside-floor',
        unit_number: null,
        offers: [],
      },
      ...Array.from({ length: 98 }, (_, i) => ({
        id: 'known-' + i,
        building_id: 'building',
        floor_id: 'floor2',
        unit_number: String(i),
        offers: [],
      })),
    ],
  }));
  await show();
  const board = within(
    await screen.findByRole('region', { name: 'Шахматка помещений' }),
  );
  expect(
    board.getByText(/Показаны первые 100 помещений организации/),
  ).toBeTruthy();
  const building = board.getByRole('combobox', { name: 'Корпус' });
  fireEvent.change(building, { target: { value: '' } });
  expect(
    board.getByRole('option', { name: 'Без привязки к этажу' }),
  ).toBeTruthy();
  expect(board.getByText('Помещение № У1')).toBeTruthy();
  fireEvent.change(building, { target: { value: 'outside-building' } });
  expect(
    board.getByRole('option', { name: /Корпус за пределами выборки/ }),
  ).toBeTruthy();
  expect(
    board.getByRole('option', { name: /Этаж за пределами выборки/ }),
  ).toBeTruthy();
  expect(board.getByText('Помещение без номера')).toBeTruthy();
  expect(board.queryByText('Помещение № У1')).toBeNull();
});

test.each([
  {
    parent: 'Северный парк',
    button: 'Добавить корпус',
    save: 'Создать корпус',
    endpoint: 'buildings',
    fields: {
      'Название корпуса': 'Новая башня',
      'Населённый пункт': 'Тестоград',
      'Адрес корпуса': 'Тестовый проезд, 4',
      Широта: '56.1',
      Долгота: '38.7',
      'Плановая дата сдачи': '2029-09-30',
      'Статус сдачи': 'under_construction',
    },
    payload: {
      organizationId: 'one',
      complexId: 'complex',
      name: 'Новая башня',
      completionDate: '2029-09-30',
      completionStatus: 'under_construction',
      address: {
        locality: 'Тестоград',
        formatted: 'Тестовый проезд, 4',
        latitude: 56.1,
        longitude: 38.7,
      },
    },
  },
  {
    parent: 'Башня А',
    button: 'Добавить секцию',
    save: 'Создать секцию',
    endpoint: 'sections',
    fields: { 'Название секции': 'Восточная' },
    payload: { buildingId: 'building', name: 'Восточная' },
  },
  {
    parent: 'Подъезд Б',
    button: 'Добавить этаж',
    save: 'Создать этаж',
    endpoint: 'floors',
    fields: { 'Номер этажа': '-1' },
    payload: { sectionId: 'section', number: -1 },
  },
])(
  'adds a child under $parent by the server contract for $endpoint',
  async (entry) => {
    let release!: () => void;
    const writes: unknown[] = [];
    const attempts: (string | undefined)[] = [];
    setup(async (path, method, body, options) => {
      if (method === 'POST') {
        expect(path).toBe('v1/structures/' + entry.endpoint);
        writes.push(body);
        attempts.push(options?.idempotencyKey);
        if (writes.length === 1) {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          throw new Error('Lost response');
        }
        return { id: 'new' };
      }
      return tree;
    });
    await show(true);
    const row = (
      await screen.findByText(entry.parent, { selector: 'strong' })
    ).closest('li')!;
    fireEvent.click(
      within(row).getByRole('button', { name: new RegExp('^' + entry.button) }),
    );
    const form = within(row).getByRole('form');
    if (entry.endpoint === 'floors') {
      for (const invalid of ['', '0.5', '-11', '201']) {
        fireEvent.change(within(form).getByLabelText('Номер этажа'), {
          target: { value: invalid },
        });
        fireEvent.submit(form);
        expect(writes).toHaveLength(0);
      }
    }
    for (const [label, value] of Object.entries(entry.fields)) {
      fireEvent.change(within(form).getByLabelText(label), {
        target: { value },
      });
    }
    fireEvent.click(within(form).getByRole('button', { name: entry.save }));
    fireEvent.submit(form);
    await waitFor(() => expect(writes).toHaveLength(1));
    await act(async () => {
      release();
    });
    await within(form).findByRole('alert');
    fireEvent.submit(form);
    await waitFor(() =>
      expect(
        screen.queryByRole('form', { name: form.getAttribute('aria-label')! }),
      ).toBeNull(),
    );
    expect(writes).toEqual([entry.payload, entry.payload]);
    expect(attempts[0]).toBeTruthy();
    expect(attempts[1]).toBe(attempts[0]);
  },
);

test('a reader sees the hierarchy without building, section or floor creation actions', async () => {
  setup(() => tree);
  await show(false);
  await screen.findByText('Северный парк', { selector: 'strong' });
  expect(
    screen.queryByRole('button', { name: /Добавить (корпус|секцию|этаж)/ }),
  ).toBeNull();
  expect(
    screen.queryByRole('button', { name: /Изменить срок и статус сдачи/ }),
  ).toBeNull();
});

test('a historical planned date stays separate from the explicit status, including a retry', async () => {
  const attempts: (string | undefined)[] = [];
  setup((path, method, body, options) => {
    if (path === 'v1/structures/buildings/building' && method === 'PATCH') {
      expect(body).toEqual({
        version: 1,
        completionDate: '2020-03-31',
        completionStatus: 'completed',
      });
      attempts.push(options?.idempotencyKey);
      if (attempts.length === 1) throw new Error('Lost response');
      return {
        id: 'building',
        completion_date: '2020-03-31',
        completion_status: 'completed',
        version: 2,
      };
    }
    return tree;
  });
  await show(true);
  const button = await screen.findByRole('button', {
    name: 'Изменить срок и статус сдачи · Башня А',
  });
  const building = within(button.closest('li')!);
  expect(
    building.getByText(
      'Статус сдачи не указан · Плановая дата сдачи 31.03.2020',
    ),
  ).toBeTruthy();
  fireEvent.click(button);
  const form = building.getByRole('form');
  fireEvent.change(within(form).getByLabelText('Статус сдачи'), {
    target: { value: 'completed' },
  });
  fireEvent.submit(form);
  await within(form).findByRole('alert');
  fireEvent.submit(form);
  await building.findByText('Сдан · Плановая дата сдачи 31.03.2020');
  expect(attempts[0]).toBeTruthy();
  expect(attempts).toEqual([attempts[0], attempts[0]]);
  fireEvent.click(
    building.getByRole('button', { name: /Изменить срок и статус сдачи/ }),
  );
  expect(building.getByLabelText<HTMLSelectElement>('Статус сдачи').value).toBe(
    'completed',
  );
});

test('a stale version preserves the entered changes until the developer reloads the building', async () => {
  let latest = false;
  const writes: unknown[] = [];
  setup((path, method, body) => {
    if (method === 'PATCH') {
      writes.push(body);
      latest = true;
      throw new ApiError('Stale building version', 409);
    }
    return !latest
      ? tree
      : {
          ...tree,
          buildings: tree.buildings.map((row) =>
            row.id === 'building'
              ? { ...row, completion_date: '2029-09-30', version: 2 }
              : row,
          ),
        };
  });
  await show(true);
  const edit = { name: 'Изменить срок и статус сдачи · Башня А' };
  fireEvent.click(await screen.findByRole('button', edit));
  const form = screen.getByRole('form', {
    name: 'Срок и статус сдачи · Башня А',
  });
  fireEvent.change(within(form).getByLabelText('Плановая дата сдачи'), {
    target: { value: '' },
  });
  fireEvent.submit(form);
  await within(form).findByRole('alert');
  expect(
    within(form).getByLabelText<HTMLInputElement>('Плановая дата сдачи').value,
  ).toBe('');
  fireEvent.submit(form);
  expect(writes).toEqual([
    { version: 1, completionDate: null, completionStatus: null },
  ]);
  fireEvent.click(
    within(form).getByRole('button', { name: 'Загрузить текущую версию' }),
  );
  fireEvent.click(await screen.findByRole('button', edit));
  expect(
    screen.getByLabelText<HTMLInputElement>('Плановая дата сдачи').value,
  ).toBe('2029-09-30');
});

test('a loaded floor keeps its number when only its section is outside the hierarchy sample', async () => {
  setup(() => ({
    ...tree,
    floors: [{ id: 'mezzanine', number: -1, section_id: 'absent' }],
    units: [
      {
        id: 'cellar',
        unit_number: 'Ц1',
        building_id: 'building',
        floor_id: 'mezzanine',
        offers: [],
      },
    ],
  }));
  await show();
  const board = within(
    await screen.findByRole('region', { name: 'Шахматка помещений' }),
  );
  expect(
    board.getByRole('option', {
      name: 'Этаж -1 · секция за пределами выборки',
    }),
  ).toBeTruthy();
  expect(board.getByText('Помещение № Ц1')).toBeTruthy();
});
