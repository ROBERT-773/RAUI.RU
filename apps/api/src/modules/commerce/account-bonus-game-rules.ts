import { randomInt } from 'node:crypto';
import { z } from 'zod';

const dailyReward = 50;
const promotionCost = 300;
const maximumBalance = 1_000_000_000;
const mood = z.enum(['deal', 'tired', 'focus']);
const channel = z.enum(['raui', 'other']);
const scenario = z.enum(['tourist', 'bargainer', 'number-hunter']);
const scenarioRewards = {
  tourist: { brief: 120, tour: 20, 'virtual-tour': 70 },
  bargainer: { comparables: 120, 'instant-discount': 20, counteroffer: 70 },
  'number-hunter': { 'in-app-chat': 120, 'public-profile': 70, decline: 20 },
} as const;

const wheel = [
  { id: 'bonuses-50', label: '+50 бонусов', bonuses: 50, tokens: 0 },
  { id: 'bonuses-100', label: '+100 бонусов', bonuses: 100, tokens: 0 },
  { id: 'bonuses-150', label: '+150 бонусов', bonuses: 150, tokens: 0 },
  { id: 'bonuses-200', label: '+200 бонусов', bonuses: 200, tokens: 0 },
  { id: 'bonuses-300', label: '+300 бонусов', bonuses: 300, tokens: 0 },
  { id: 'token', label: '+1 жетон', bonuses: 0, tokens: 1 },
] as const;

type ScenarioId = z.infer<typeof scenario>;
type MoodId = z.infer<typeof mood>;
type PromotionChannel = z.infer<typeof channel>;

const scenarioAction = z.strictObject({
  action: z.literal('scenario'),
  scenarioId: scenario,
  choiceId: z.string().max(20),
});

export const bonusGameActionInput = z
  .discriminatedUnion('action', [
    z.strictObject({ action: z.literal('check-in'), mood }),
    scenarioAction,
    z.strictObject({
      action: z.literal('spin'),
      expectedSpinCount: z.int().min(0).max(maximumBalance),
    }),
    z.strictObject({ action: z.literal('promote'), channel }),
  ])
  .superRefine((action, context) => {
    if (
      action.action === 'scenario' &&
      !Object.hasOwn(scenarioRewards[action.scenarioId], action.choiceId)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['choiceId'],
        message: 'Выберите ответ из этого кейса.',
      });
    }
  });

export type GameProgress = {
  bonuses: number;
  tokens: number;
  checkInDay: string | null;
  checkInMood: MoodId | null;
  completedScenarios: Partial<Record<ScenarioId, string>>;
  spinCount: number;
  lastSpinSegment: number | null;
  promotedChannels: PromotionChannel[];
};

export function initialGameProgress(): GameProgress {
  return {
    bonuses: 700,
    tokens: 1,
    checkInDay: null,
    checkInMood: null,
    completedScenarios: {},
    spinCount: 0,
    lastSpinSegment: null,
    promotedChannels: [],
  };
}

const promotion = z.strictObject({
  channel,
  cost: z.literal(promotionCost),
  requests: z.int().nonnegative(),
  lostRequests: z.int().nonnegative(),
});

export const bonusGameResponse = z.strictObject({
  version: z.literal(1),
  bonuses: z.int().nonnegative(),
  tokens: z.int().nonnegative(),
  rounds: z.int().nonnegative(),
  today: z.iso.date(),
  checkInDay: z.iso.date().nullable(),
  checkInMood: mood.nullable(),
  completedScenarios: z.partialRecord(scenario, z.string()),
  spinCount: z.int().nonnegative(),
  lastSpin: z
    .strictObject({
      number: z.int().positive(),
      segmentIndex: z
        .int()
        .min(0)
        .max(wheel.length - 1),
      reward: z.strictObject({
        id: z.string(),
        label: z.string(),
        bonuses: z.int().nonnegative(),
        tokens: z.int().nonnegative(),
      }),
    })
    .nullable(),
  promotions: z.partialRecord(channel, promotion),
});

const promotionResults = {
  raui: { channel: 'raui', cost: promotionCost, requests: 6, lostRequests: 0 },
  other: {
    channel: 'other',
    cost: promotionCost,
    requests: 3,
    lostRequests: 3,
  },
} as const;

export function gameView(
  progress: GameProgress,
  today: string,
): z.infer<typeof bonusGameResponse> {
  const { lastSpinSegment, promotedChannels, ...state } = progress;
  const reward = lastSpinSegment === null ? null : wheel[lastSpinSegment];
  return {
    ...state,
    version: 1,
    today,
    rounds: Object.keys(state.completedScenarios).length,
    lastSpin:
      reward && lastSpinSegment !== null
        ? { number: state.spinCount, segmentIndex: lastSpinSegment, reward }
        : null,
    promotions: Object.fromEntries(
      promotedChannels.map((name) => [name, promotionResults[name]]),
    ),
  };
}

/** Called under the account's row lock. A no-op keeps the original object. */
export function changeGame(
  progress: GameProgress,
  action: z.infer<typeof bonusGameActionInput>,
  today: string,
  choose: (max: number) => number = randomInt,
): GameProgress {
  switch (action.action) {
    case 'check-in': {
      if (progress.checkInDay && progress.checkInDay >= today) return progress;
      const grantToken = progress.checkInDay !== null || progress.tokens === 0;
      return {
        ...progress,
        bonuses: Math.min(maximumBalance, progress.bonuses + dailyReward),
        tokens: Math.min(maximumBalance, progress.tokens + Number(grantToken)),
        checkInDay: today,
        checkInMood: action.mood,
      };
    }
    case 'scenario': {
      const { scenarioId, choiceId } = action;
      if (progress.completedScenarios[scenarioId]) return progress;
      const options: Readonly<Record<string, number>> =
        scenarioRewards[scenarioId];
      if (!Object.hasOwn(options, choiceId)) return progress;
      const reward = options[choiceId]!;
      return {
        ...progress,
        bonuses: Math.min(maximumBalance, progress.bonuses + reward),
        tokens: Math.min(maximumBalance, progress.tokens + 1),
        completedScenarios: {
          ...progress.completedScenarios,
          [scenarioId]: choiceId,
        },
      };
    }
    case 'spin': {
      if (
        !progress.tokens ||
        progress.spinCount !== action.expectedSpinCount ||
        progress.spinCount >= maximumBalance
      )
        return progress;
      const index = choose(wheel.length);
      const reward = wheel[index];
      if (!reward) throw new RangeError('Wheel segment out of bounds');
      return {
        ...progress,
        bonuses: Math.min(maximumBalance, progress.bonuses + reward.bonuses),
        tokens: progress.tokens - 1 + reward.tokens,
        spinCount: progress.spinCount + 1,
        lastSpinSegment: index,
      };
    }
    case 'promote':
      if (
        progress.bonuses < promotionCost ||
        progress.promotedChannels.includes(action.channel)
      )
        return progress;
      return {
        ...progress,
        bonuses: progress.bonuses - promotionCost,
        promotedChannels: [...progress.promotedChannels, action.channel],
      };
  }
}
