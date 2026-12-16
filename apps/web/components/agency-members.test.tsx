import { afterEach, expect, test, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { api } from '../lib/client';
import AgencyMembers from './agency-members';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const path = 'v1/organizations/agency/members';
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
