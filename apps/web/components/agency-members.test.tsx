import { afterEach, expect, test, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { api } from '../lib/client';
import AgencyMembers from './agency-members';
import AgencyPublicProfiles from './agency-public-profiles';
import PartnerDesk from './partner-desk';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const path = 'v1/organizations/agency/members';
const ownProfile = 'v1/search/professional-profile';
const portrait = location.origin + '/api/' + ownProfile + '/image/portrait';
const membership = {
  id: 'agency',
  name: 'Бюро',
  kind: 'agency',
  active: true,
  membership_role: 'owner',
  membership_active: true,
};
const office = { id: 'office', name: 'Центральный', address: 'Улица Мира, 3' };
const employees = [
  {
    user_id: 'lead',
    display_name: 'Руководитель',
    role: 'owner',
    active: true,
  },
  {
    user_id: 'anna',
    display_name: 'Анна',
    role: 'member',
    active: true,
    first_name: 'Анна',
    last_name: 'Орлова',
    work_phone: '+7 999 000-00-00',
    work_email: 'anna@agency.ru',
    office_id: office.id,
  },
  { user_id: 'guest', display_name: 'Николай', role: 'member', active: false },
];
function ownerDesk(page: 'card' | 'team', id = 'lead') {
  return (
    <PartnerDesk
      name="Иван"
      userId={id}
      role="agency"
      page={page}
      heading="Кабинет"
    >
      <AgencyPublicProfiles key={id} userId={id} canCreate view={page} />
    </PartnerDesk>
  );
}

function serveDesk(organization = membership) {
  vi.mocked(api).mockImplementation(async (endpoint, method) => {
    if (endpoint === 'v1/organizations') return [organization];
    if (endpoint === path) return employees;
    if (endpoint.endsWith('/workspace'))
      return { offices: [office], stats: {} };
    if (endpoint === ownProfile)
      return {
        profile: {
          id: 'agent',
          name: 'Иван',
          imageId: 'portrait',
          published: false,
          regionCodes: [],
        },
      };
    if (endpoint === ownProfile + '/image/portrait' && method === 'DELETE')
      return { imageId: null };
    return { items: [], reviewCount: 0 };
  });
}

test('the owner sees one private portrait in the sidebar and their own team row only', async () => {
  serveDesk();
  const { container, rerender } = render(ownerDesk('team'));
  const row = (await screen.findByText('Руководитель')).closest('tr')!;
  await waitFor(() => expect(row.querySelector('img')?.src).toBe(portrait));
  expect(container.querySelector<HTMLImageElement>('aside img')?.src).toBe(
    portrait,
  );
  expect(container.querySelectorAll('tbody img')).toHaveLength(1);
  for (const route of ['v1/organizations', ownProfile]) {
    expect(
      vi.mocked(api).mock.calls.filter(([url]) => url === route),
    ).toHaveLength(1);
  }
  fireEvent.error(row.querySelector('img')!);
  expect(row.querySelector('img')).toBeNull();
  expect(within(row).getByText('Р')).toBeTruthy();
  vi.mocked(api).mockClear();
  serveDesk({ ...membership, membership_role: 'member' });
  rerender(ownerDesk('team', 'anna'));
  expect(container.querySelector('aside img')).toBeNull();
  await screen.findByText('Анна Орлова');
  expect(container.querySelector('tbody img')).toBeNull();
  expect(api).not.toHaveBeenCalledWith(ownProfile);
});

test('accepting an invitation refreshes membership even while the initial shared lookup is pending', async () => {
  let release!: () => void;
  const first = new Promise<never[]>((resolve) => {
    release = () => resolve([]);
  });
  let reads = 0;
  const inbox = 'v1/me/organization-invitations';
  vi.mocked(api).mockImplementation(async (endpoint) => {
    if (endpoint === 'v1/organizations')
      return ++reads === 1
        ? first
        : [{ ...membership, membership_role: 'member' }];
    if (endpoint === inbox)
      return {
        items: [
          {
            id: 'invite',
            organizationId: 'agency',
            organizationName: 'Бюро',
            role: 'member',
          },
        ],
      };
    if (endpoint.endsWith('/workspace'))
      return { offices: [office], stats: {} };
    if (endpoint === path) return employees;
    return { items: [] };
  });
  render(ownerDesk('team', 'anna'));
  const accept = await screen.findByText('Принять');
  expect(reads).toBe(1);
  fireEvent.click(accept);
  await screen.findByText('Анна Орлова');
  expect(api).toHaveBeenCalledWith(inbox + '/invite/accept', 'POST', {});
  expect(reads).toBe(2);
  await act(async () => {
    release();
    await first;
  });
  expect(screen.getByText('Анна Орлова')).toBeTruthy();
  expect(api).not.toHaveBeenCalledWith(ownProfile);
});

test('the card editor supplies the portrait and its removal to the sidebar without a duplicate read', async () => {
  serveDesk();
  const { container } = render(ownerDesk('card'));
  await waitFor(() =>
    expect(container.querySelector<HTMLImageElement>('aside img')?.src).toBe(
      portrait,
    ),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Использовать инициалы' }),
  );
  await waitFor(() => expect(container.querySelector('aside img')).toBeNull());
  expect(api).toHaveBeenCalledWith(ownProfile + '/image/portrait', 'DELETE');
  expect(
    vi.mocked(api).mock.calls.filter(([url]) => url === ownProfile),
  ).toHaveLength(1);
});

test('only the agency owner gets the personal profile link on their own row', async () => {
  serve();
  const { rerender } = render(
    <AgencyMembers
      agencyId="agency"
      userId="lead"
      role="owner"
      ownerWorkspace
    />,
  );
  const open = await screen.findAllByRole('button', {
    name: 'Редактировать карточку',
  });
  fireEvent.click(open[0]!);
  const action = screen.getByRole('link', { name: /Я также работаю агентом/ });
  expect(action.getAttribute('href')).toBe('/account?section=card');
  fireEvent.click(open[1]!);
  expect(
    screen.queryByRole('link', { name: /Я также работаю агентом/ }),
  ).toBeNull();
  fireEvent.click(open[0]!);
  rerender(
    <AgencyMembers
      agencyId="agency"
      userId="lead"
      role="owner"
      kind="developer"
      ownerWorkspace
    />,
  );
  expect(
    screen.queryByRole('link', { name: /Я также работаю агентом/ }),
  ).toBeNull();
  rerender(<AgencyMembers agencyId="agency" userId="lead" role="owner" />);
  expect(
    screen.queryByRole('link', { name: /Я также работаю агентом/ }),
  ).toBeNull();
});
function serve() {
  vi.mocked(api).mockImplementation(async (url) =>
    url === path ? employees : { items: [], nextCursor: null },
  );
}

test('a manager can open invitations above a long list and return without losing the address or current page', async () => {
  const rows = Array.from({ length: 11 }, (_, i) => ({
    user_id: 'member-' + i,
    display_name: 'Сотрудник ' + i,
    role: 'member',
    active: true,
  }));
  vi.mocked(api).mockImplementation(async (url) =>
    url === path ? rows : { items: [], nextCursor: null },
  );
  render(<AgencyMembers agencyId="agency" userId="lead" role="owner" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Дальше' }));
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('tabpanel')),
  );
  const toggle = screen.getByRole('button', { name: 'Пригласить сотрудника' });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  const field = screen.getByLabelText('Email сотрудника');
  await waitFor(() => expect(document.activeElement).toBe(field));
  fireEvent.change(field, { target: { value: 'test@example.org' } });
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(document.activeElement).toBe(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(screen.getByLabelText('Email сотрудника')).toHaveProperty(
    'value',
    'test@example.org',
  );
  expect(screen.getByText('11–11 из 11')).toBeTruthy();
  expect(api).not.toHaveBeenCalledWith(
    expect.anything(),
    'POST',
    expect.anything(),
  );
});

test('employee search matches name parts in either order, with total counts for active and former colleagues', async () => {
  serve();
  render(
    <AgencyMembers
      agencyId="agency"
      userId="lead"
      role="owner"
      offices={[office]}
    />,
  );
  const table = await screen.findByRole('table');
  expect(
    within(table)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent),
  ).toEqual(['Сотрудник', 'Контакты', 'Офис', 'Действия']);
  expect(within(table).getByText('Центральный')).toBeTruthy();
  expect(
    within(table)
      .getByRole('link', { name: 'anna@agency.ru' })
      .getAttribute('href'),
  ).toBe('mailto:anna@agency.ru');
  const search = screen.getByRole('searchbox', {
    name: 'Поиск по имени, роли или статусу',
  });
  fireEvent.change(search, { target: { value: ' орЛ  АНН ' } });
  expect(within(table).getByText('Анна Орлова')).toBeTruthy();
  expect(within(table).queryByText('Руководитель')).toBeNull();
  expect(screen.getByRole('tab', { name: 'Действующие 2' })).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Бывшие 1' }));
  expect(await screen.findByText('Сотрудники не найдены.')).toBeTruthy();
  fireEvent.change(search, { target: { value: '' } });
  expect(within(table).getByText('Николай')).toBeTruthy();
  expect(within(table).queryByText('Анна Орлова')).toBeNull();
});

test('role and status search filter the real directory and pagination resets with the filter', async () => {
  const rows = [
    ...employees,
    ...Array.from({ length: 10 }, (_, index) => ({
      user_id: 'extra-' + index,
      display_name: `Риелтор ${index + 1}`,
      role: 'member',
      active: true,
    })),
  ];
  vi.mocked(api).mockImplementation(async (url) => (url === path ? rows : []));
  render(<AgencyMembers agencyId="agency" userId="member" role="member" />);

  const table = await screen.findByRole('table');
  const pager = screen.getByRole('navigation', {
    name: 'Страницы сотрудников',
  });
  expect(
    screen.queryByRole('button', { name: 'Пригласить сотрудника' }),
  ).toBeNull();
  expect(screen.queryByLabelText('Email сотрудника')).toBeNull();
  expect(within(pager).getByText('1–10 из 12')).toBeTruthy();
  fireEvent.click(within(pager).getByRole('button', { name: 'Дальше' }));
  expect(within(pager).getByText('11–12 из 12')).toBeTruthy();
  expect(within(table).getByText('Риелтор 10')).toBeTruthy();
  expect(within(table).queryByText('Руководитель')).toBeNull();

  const filter = screen.getByRole('combobox', { name: 'Роль сотрудника' });
  fireEvent.change(filter, { target: { value: 'owner' } });
  expect(within(table).getByText('Руководитель')).toBeTruthy();
  expect(within(table).queryByText('Риелтор 10')).toBeNull();
  expect(
    screen.queryByRole('navigation', { name: 'Страницы сотрудников' }),
  ).toBeNull();

  fireEvent.change(filter, { target: { value: '' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Бывшие 1' }));
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'бывший сотрудник' },
  });
  expect(within(table).getByText('Николай')).toBeTruthy();
  expect(within(table).getByText('Бывший')).toBeTruthy();
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'активен' },
  });
  expect(within(table).getByText('Сотрудники не найдены.')).toBeTruthy();
  expect(api).toHaveBeenCalledExactlyOnceWith(path);
});

test('a member fills their own required corporate fields without reusing private login contacts', async () => {
  const self = {
    ...employees[0]!,
    user_id: 'self',
    role: 'member',
    display_name: 'Профиль',
    phone: '+79991112233',
    email: 'personal@example.org',
  };
  let rows: Array<Record<string, unknown>> = [self, employees[1]!];
  vi.mocked(api).mockImplementation(async (url, method, body) => {
    if (url === path && !method) return rows;
    if (url === path + '/self/profile' && method === 'PATCH') {
      expect(body).toEqual({
        firstName: 'Иван',
        lastName: 'Петров',
        phone: '+7 999 456-78-90',
        email: 'ivan@agency.ru',
        officeId: office.id,
      });
      rows = [
        {
          ...self,
          first_name: 'Иван',
          last_name: 'Петров',
          work_phone: '+7 999 456-78-90',
          work_email: 'ivan@agency.ru',
          office_id: office.id,
        },
        employees[1]!,
      ];
      return { saved: true };
    }
    throw new Error('Unexpected request ' + url);
  });
  render(
    <AgencyMembers
      agencyId="agency"
      userId="self"
      role="member"
      offices={[office]}
    />,
  );
  await screen.findByText('Профиль');
  expect(
    screen.getAllByRole('button', { name: 'Редактировать карточку' }),
  ).toHaveLength(1);
  fireEvent.click(
    screen.getByRole('button', { name: 'Редактировать карточку' }),
  );
  const form = screen.getByRole('form', { name: 'Карточка сотрудника' });
  for (const [label, value] of Object.entries({
    Имя: 'Иван',
    Фамилия: 'Петров',
    'Рабочий телефон': '+7 999 456-78-90',
    'Рабочая почта': 'ivan@agency.ru',
  })) {
    const field = within(form).getByLabelText(label) as HTMLInputElement;
    expect(field.required).toBe(true);
    expect(field.value).toBe('');
    fireEvent.change(field, { target: { value } });
  }
  fireEvent.change(within(form).getByLabelText('Офис'), {
    target: { value: office.id },
  });
  fireEvent.click(
    within(form).getByRole('button', { name: 'Сохранить карточку' }),
  );
  await screen.findByText('Иван Петров');
  expect(screen.queryByText('personal@example.org')).toBeNull();
  expect(
    screen.queryByRole('form', { name: 'Карточка сотрудника' }),
  ).toBeNull();
});

test('admin edits members, preserves an assigned office in a legacy desk and can disable access', async () => {
  let rows = [...employees];
  vi.mocked(api).mockImplementation(async (url, method, body) => {
    if (url === path && !method) return rows;
    if (url === path + '/anna/profile' && method === 'PATCH')
      return { saved: true };
    if (url === path && method === 'PATCH') {
      expect(body).toEqual({ userId: 'anna', role: 'member', active: false });
      rows = rows.map((m) =>
        m.user_id === 'anna' ? { ...m, active: false } : m,
      );
      return { saved: true };
    }
    return { items: [], nextCursor: null };
  });
  render(<AgencyMembers agencyId="agency" userId="admin" role="admin" />);
  await screen.findByText('Анна Орлова');
  expect(
    screen.getAllByRole('button', { name: 'Редактировать карточку' }),
  ).toHaveLength(1);
  fireEvent.click(
    screen.getByRole('button', { name: 'Редактировать карточку' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить карточку' }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      path + '/anna/profile',
      'PATCH',
      expect.objectContaining({ officeId: office.id }),
    ),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('form', { name: 'Карточка сотрудника' }),
    ).toBeNull(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Отключить доступ' }));
  fireEvent.click(await screen.findByRole('tab', { name: 'Бывшие 2' }));
  expect(screen.getByText('Анна Орлова')).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Редактировать карточку' }),
  ).toBeNull();
});
