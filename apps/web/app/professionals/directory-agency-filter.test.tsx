import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import DirectoryAgencyFilter from './directory-agency-filter';

const first = { id: '60115635-3099-4518-bb7c-c0897f87653c', name: 'Линия' };
const second = { id: '638696da-01c7-4875-91d1-1dc4af690462', name: 'Опора' };
const data = (items: (typeof first)[], hasMore = false) =>
  Response.json({ items, hasMore });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderFilter() {
  const submit = vi.fn((event) => event.preventDefault());
  const { getByTestId } = render(
    <form data-testid="directory-form" onSubmit={submit}>
      <DirectoryAgencyFilter />
      <button type="submit">Найти</button>
    </form>,
  );
  return { form: getByTestId('directory-form') as HTMLFormElement, submit };
}

test('agency options load on demand, persist through a failed next page and submit just the selected ID', async () => {
  const lookup = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(data([first], true))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(data([second]));
  vi.stubGlobal('fetch', lookup);
  const { form, submit } = renderFilter();
  expect(lookup).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Агентство Любое агентство' }),
  );
  const search = screen.getByRole('searchbox', { name: 'Найти агентство' });
  expect(document.activeElement).toBe(search);
  await screen.findByRole('button', { name: first.name });
  const loadMore = screen.getByRole('button', { name: 'Ещё агентства' });
  loadMore.focus();
  fireEvent.click(loadMore);
  await screen.findByText('Не удалось загрузить агентства.');
  expect(screen.getByRole('button', { name: first.name })).toBeTruthy();
  const retry = screen.getByRole('button', { name: 'Повторить' });
  expect(document.activeElement).toBe(retry);
  fireEvent.click(retry);
  const choice = await screen.findByRole('button', { name: second.name });
  expect(document.activeElement).toBe(loadMore);
  fireEvent.click(choice);
  expect(
    lookup.mock.calls.map(([url]) =>
      new URL(String(url), 'https://raui.example').searchParams.get('page'),
    ),
  ).toEqual(['1', '2', '2']);
  expect(submit).not.toHaveBeenCalled();
  expect(new FormData(form).get('agency')).toBe(second.id);
  const selected = screen.getByRole('button', { name: 'Агентство Опора' });
  expect(document.activeElement).toBe(selected);
  fireEvent.click(selected);
  fireEvent.click(screen.getByRole('button', { name: 'Любое агентство' }));
  expect(new FormData(form).has('agency')).toBe(false);
});

test('a late response for the previous name cannot replace current results, and Escape restores focus', async () => {
  let resolveFirst!: (response: Response) => void;
  const firstResponse = new Promise<Response>((resolve) => {
    resolveFirst = resolve;
  });
  const lookup = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(firstResponse)
    .mockResolvedValueOnce(data([second]));
  vi.stubGlobal('fetch', lookup);
  const { submit } = renderFilter();
  const trigger = screen.getByRole('button', {
    name: 'Агентство Любое агентство',
  });
  fireEvent.click(trigger);
  await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
  const search = screen.getByRole('searchbox', { name: 'Найти агентство' });
  fireEvent.change(search, { target: { value: '  Опора  ' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  await screen.findByRole('button', { name: second.name });
  expect(String(lookup.mock.calls[1]?.[0])).toContain(
    'q=%D0%9E%D0%BF%D0%BE%D1%80%D0%B0&page=1',
  );
  expect(lookup.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await act(async () => resolveFirst(data([first])));
  expect(screen.queryByRole('button', { name: first.name })).toBeNull();
  expect(screen.getByRole('button', { name: second.name })).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(
    screen.queryByRole('searchbox', { name: 'Найти агентство' }),
  ).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test('returning to an earlier search waits for current options before a choice can be made', async () => {
  let resolveLatest!: (response: Response) => void;
  const latest = new Promise<Response>((resolve) => {
    resolveLatest = resolve;
  });
  vi.stubGlobal(
    'fetch',
    vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(data([first]))
      .mockReturnValueOnce(latest),
  );
  renderFilter();
  fireEvent.click(
    screen.getByRole('button', { name: 'Агентство Любое агентство' }),
  );
  await screen.findByRole('button', { name: first.name });
  const search = screen.getByRole('searchbox', { name: 'Найти агентство' });
  fireEvent.change(search, { target: { value: 'Опора' } });
  fireEvent.change(search, { target: { value: '' } });
  expect(screen.queryByRole('button', { name: first.name })).toBeNull();
  await act(async () => resolveLatest(data([second])));
  expect(await screen.findByRole('button', { name: second.name })).toBeTruthy();
});
