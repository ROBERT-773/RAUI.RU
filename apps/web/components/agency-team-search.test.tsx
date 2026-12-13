import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import AgencyTeamSearch from './agency-team-search';
import { agencyReturn } from '../lib/professional-team';

const replace = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
const agencyId = '54e9bb2a-2bdc-4095-9538-ff28aee01af2';
const memberId = '729594ed-5642-4e16-a26d-c6c76c98166c';
const agencyPath = '/professionals/' + agencyId;

afterEach(() => {
  cleanup();
  replace.mockReset();
  vi.useRealTimers();
});

test('typed team search replaces the URL once and resets only team pagination', () => {
  vi.useFakeTimers();
  render(
    <AgencyTeamSearch
      href={agencyPath}
      filters={{ region: 'moscow', page: '2', reviewsPage: '3' }}
      query=""
      page={2}
    />,
  );
  const search = screen.getByRole('searchbox', { name: 'Найти в команде' });
  fireEvent.change(search, { target: { value: 'ел' } });
  act(() => vi.advanceTimersByTime(180));
  fireEvent.change(search, { target: { value: 'елкина' } });
  act(() => vi.advanceTimersByTime(300));
  expect(replace).toHaveBeenCalledTimes(1);
  const [target, options] = replace.mock.calls[0]!;
  const url = new URL(target, 'https://raui.example');
  expect(url.pathname).toBe(agencyPath);
  expect(Object.fromEntries(url.searchParams)).toEqual({
    region: 'moscow',
    page: '2',
    reviewsPage: '3',
    teamQ: 'елкина',
  });
  expect(url.hash).toBe('#agency-team');
  expect(options).toEqual({ scroll: false });
  fireEvent.change(search, { target: { value: '' } });
  act(() => vi.advanceTimersByTime(300));
  expect(replace.mock.calls[1]?.[0]).toBe(
    agencyPath + '?region=moscow&page=2&reviewsPage=3#agency-team',
  );
});

test('an unrelated or malformed agency cannot become the team return link', () => {
  const memberships = [{ id: agencyId, name: 'Агентство' }];
  expect(
    agencyReturn(
      'agency=b3e50505-22c6-437b-b17e-9ab5d3eb6583&teamQ=анна',
      memberId,
      memberships,
      ['moscow'],
    ),
  ).toBeNull();
  expect(
    agencyReturn('agency=https%3A%2F%2Fexample.com', memberId, memberships, [
      'moscow',
    ]),
  ).toBeNull();
});
