import { createElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../lib/client';
import { BonusGame } from './bonus-game';
import type { BonusGameState } from './game';

vi.mock('../../lib/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/client')>()),
  api: vi.fn(),
}));
vi.mock('next/image', () => ({ default: () => null }));

const endpoint = 'v1/account/bonus-game';

function state(overrides: Partial<BonusGameState> = {}): BonusGameState {
  return {
    version: 1,
    bonuses: 700,
    tokens: 1,
    rounds: 0,
    checkInDay: null,
    checkInMood: null,
    completedScenarios: {},
    spinCount: 0,
    lastSpin: null,
    promotions: {},
    today: '2026-12-13',
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(api).mockReset();
  localStorage.clear();
});
afterEach(cleanup);

describe('authenticated bonus game', () => {
  it('uses the profile name, API check-in date and server balance', async () => {
    const user = userEvent.setup();
    vi.mocked(api)
      .mockResolvedValueOnce(state())
      .mockResolvedValueOnce(
        state({
          bonuses: 925,
          checkInDay: '2026-12-13',
          checkInMood: 'deal',
        }),
      );
    // The local preview save must be unable to influence server-backed play.
    localStorage.setItem(
      'raui.bonus-game-preview',
      JSON.stringify({ bonuses: 30_000, name: 'Чужой профиль' }),
    );
    render(
      createElement(BonusGame, {
        profileName: 'Дарья Ким',
        userId: 'player-a',
      }),
    );

    expect(
      screen.getByRole('heading', { name: 'Привет, Дарья Ким!' }),
    ).toBeTruthy();
    await screen.findByRole('link', { name: 'Демобаланс: 700 бонусов' });
    await user.click(screen.getByRole('button', { name: 'Закрыл сделку!' }));

    await screen.findByRole('link', { name: 'Демобаланс: 925 бонусов' });
    expect(screen.getByText('+50 бонусов сегодня')).toBeTruthy();
    expect(vi.mocked(api)).toHaveBeenNthCalledWith(1, endpoint);
    expect(vi.mocked(api)).toHaveBeenNthCalledWith(
      2,
      endpoint,
      'POST',
      { action: 'check-in', mood: 'deal' },
      { requireSession: true },
    );
    expect(localStorage.length).toBe(1);
  });

  it('ignores a previous account response after the profile changes', async () => {
    let resolvePrevious: (value: BonusGameState) => void = () => undefined;
    vi.mocked(api)
      .mockImplementationOnce(
        () =>
          new Promise<BonusGameState>((resolve) => {
            resolvePrevious = resolve;
          }),
      )
      .mockResolvedValueOnce(state({ bonuses: 801 }));
    const { rerender } = render(
      createElement(BonusGame, { profileName: 'Дарья', userId: 'player-a' }),
    );
    rerender(
      createElement(BonusGame, { profileName: null, userId: 'player-b' }),
    );

    await screen.findByRole('link', { name: 'Демобаланс: 801 бонусов' });
    await act(async () => {
      resolvePrevious(state({ bonuses: 902 }));
    });

    expect(screen.getByRole('heading', { name: 'Привет!' })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Демобаланс: 801 бонусов' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('link', { name: 'Демобаланс: 902 бонусов' }),
    ).toBeNull();
    expect(localStorage.length).toBe(0);
  });
});
