import { describe, expect, it, vi } from 'vitest';
import {
  bonusGameActionInput,
  bonusGameResponse,
  changeGame,
  gameView,
  initialGameProgress,
} from './account-bonus-game-rules';

const today = '2026-12-13';
const tomorrow = '2026-12-14';

describe('server-side bonus game rules', () => {
  it('only accepts choices and an expected spin version, never payouts or identity', () => {
    expect(
      bonusGameActionInput.safeParse({
        action: 'check-in',
        mood: 'deal',
        bonuses: 500000,
      }).success,
    ).toBe(false);
    expect(
      bonusGameActionInput.safeParse({
        action: 'check-in',
        mood: 'deal',
        userId: 'other',
        today: tomorrow,
      }).success,
    ).toBe(false);
    expect(
      bonusGameActionInput.safeParse({
        action: 'spin',
        expectedSpinCount: 0,
        segmentIndex: 4,
      }).success,
    ).toBe(false);
    expect(
      bonusGameActionInput.safeParse({
        action: 'scenario',
        scenarioId: 'tourist',
        choiceId: 'comparables',
      }).success,
    ).toBe(false);
    expect(
      bonusGameActionInput.safeParse({
        action: 'scenario',
        scenarioId: 'tourist',
        choiceId: '__proto__',
      }).success,
    ).toBe(false);
  });

  it('credits the daily bonus once and refuses a reversed clock', () => {
    const action = { action: 'check-in', mood: 'deal' } as const;
    const first = changeGame(initialGameProgress(), action, today);
    expect(first).toMatchObject({ bonuses: 750, tokens: 1, checkInDay: today });
    expect(changeGame(first, { ...action, mood: 'tired' }, today)).toBe(first);
    const next = changeGame(first, action, tomorrow);
    expect(next).toMatchObject({
      bonuses: 800,
      tokens: 2,
      checkInDay: tomorrow,
    });
    expect(changeGame(next, action, today)).toBe(next);
  });

  it('only uses a server-selected spin segment and rejects replays without rolling again', () => {
    const pick = vi.fn(() => 4);
    const action = { action: 'spin', expectedSpinCount: 0 } as const;
    const result = changeGame(initialGameProgress(), action, today, pick);
    expect(pick).toHaveBeenCalledExactlyOnceWith(6);
    expect(result).toMatchObject({ bonuses: 1000, tokens: 0, spinCount: 1 });
    expect(gameView(result, today).lastSpin).toMatchObject({
      number: 1,
      segmentIndex: 4,
      reward: { bonuses: 300 },
    });
    expect(changeGame(result, action, today, pick)).toBe(result);
    expect(
      changeGame(result, { ...action, expectedSpinCount: 1 }, today, pick),
    ).toBe(result);
    expect(pick).toHaveBeenCalledTimes(1);
  });

  it('credits one reward per case and charges an allowed simulation channel once', () => {
    const action = {
      action: 'scenario',
      scenarioId: 'tourist',
      choiceId: 'brief',
    } as const;
    const played = changeGame(initialGameProgress(), action, today);
    expect(played).toMatchObject({ bonuses: 820, tokens: 2 });
    expect(changeGame(played, { ...action, choiceId: 'tour' }, today)).toBe(
      played,
    );
    const simulate = { action: 'promote', channel: 'raui' } as const;
    const sent = changeGame(played, simulate, today);
    expect(changeGame(sent, simulate, today)).toBe(sent);
    const other = changeGame(sent, { ...simulate, channel: 'other' }, today);
    const result = gameView(other, today);
    expect(bonusGameResponse.parse(result)).toMatchObject({
      bonuses: 220,
      rounds: 1,
      promotions: { raui: { requests: 6 }, other: { requests: 3 } },
    });
  });
});
