export const DAILY_BONUS = 50;
export const PROMOTION_COST = 300;

export type MoodId = 'deal' | 'tired' | 'focus';
export type ScenarioId = 'tourist' | 'bargainer' | 'number-hunter';
export type PromotionChannel = 'raui' | 'other';

type CheckInMood = {
  id: MoodId;
  label: string;
  reply: string;
};

export const CHECK_IN_MOODS: readonly CheckInMood[] = [
  {
    id: 'deal',
    label: 'Закрыл сделку!',
    reply:
      'Ключи вручены. Комнатное растение в офисе назначено свидетелем успеха.',
  },
  {
    id: 'tired',
    label: 'Клиенты утомили...',
    reply:
      'Чай заварен. Клиенту, который «просто на минуточку», сегодня отвечает автоответчик.',
  },
  {
    id: 'focus',
    label: 'Готов к показам',
    reply: 'Маршрут построен. В расписании осталось место даже для обеда.',
  },
];

export type GameChoice = {
  id: string;
  label: string;
  reply: string;
  bonuses: number;
  tokens: number;
};

export type GameScenario = {
  id: ScenarioId;
  title: string;
  description: string;
  quote: string;
  choices: readonly GameChoice[];
};

export const SCENARIOS: readonly GameScenario[] = [
  {
    id: 'tourist',
    title: 'Экскурсант',
    description: 'Просит показать весь район. Бюджет и сроки пока неизвестны.',
    quote: 'А можно ещё подъезд напротив посмотреть? Я собираю впечатления.',
    choices: [
      {
        id: 'brief',
        label: 'Уточнить бюджет и выбрать два объекта',
        reply:
          'Из экскурсионной группы получился покупатель. Даже сувенирный магнит не понадобился.',
        bonuses: 120,
        tokens: 1,
      },
      {
        id: 'tour',
        label: 'Устроить показы по всему району',
        reply:
          'Двенадцать тысяч шагов есть. Предложений о покупке пока меньше.',
        bonuses: 20,
        tokens: 1,
      },
      {
        id: 'virtual-tour',
        label: 'Отправить виртуальный тур перед встречей',
        reply:
          'После виртуального балкона клиент попросил один настоящий показ.',
        bonuses: 70,
        tokens: 1,
      },
    ],
  },
  {
    id: 'bargainer',
    title: 'Торгатор',
    description: 'Сравнивает цену квартиры со стоимостью машины без колёс.',
    quote:
      'Давайте скидку сорок процентов. Я сегодня в переговорном настроении.',
    choices: [
      {
        id: 'comparables',
        label: 'Показать цены похожих объектов',
        reply:
          'Калькулятор убедил даже Торгатора. Теперь он предлагает обсуждать реальные цифры.',
        bonuses: 120,
        tokens: 1,
      },
      {
        id: 'instant-discount',
        label: 'Сразу согласиться на скидку',
        reply:
          'Торгатор удивился и попросил ещё. Переговоры перешли во второй сезон.',
        bonuses: 20,
        tokens: 1,
      },
      {
        id: 'counteroffer',
        label: 'Запросить письменное предложение',
        reply: 'На бумаге сорок процентов вдруг превратились в четыре.',
        bonuses: 70,
        tokens: 1,
      },
    ],
  },
  {
    id: 'number-hunter',
    title: 'Охотник за номерами',
    description: 'Расспрашивает о чужих контактах до выбора объекта.',
    quote: 'А номера собственников трёх соседних квартир тоже можно?',
    choices: [
      {
        id: 'in-app-chat',
        label: 'Предложить обсудить объект в чате',
        reply:
          'Контакты остались закрыты, а по квартире наконец появился конкретный вопрос.',
        bonuses: 120,
        tokens: 1,
      },
      {
        id: 'public-profile',
        label: 'Дать ссылку на публичный профиль',
        reply:
          'Охотник получил ссылку и узнал, где можно написать по объявлению.',
        bonuses: 70,
        tokens: 1,
      },
      {
        id: 'decline',
        label: 'Отказать без продолжения разговора',
        reply:
          'Поход за номерами закончился. Квартира тоже осталась за кадром.',
        bonuses: 20,
        tokens: 1,
      },
    ],
  },
];

export type WheelSegment = {
  id: string;
  label: string;
  bonuses: number;
  tokens: number;
};

export const WHEEL_SEGMENTS: readonly WheelSegment[] = [
  { id: 'bonuses-50', label: '+50 бонусов', bonuses: 50, tokens: 0 },
  { id: 'bonuses-100', label: '+100 бонусов', bonuses: 100, tokens: 0 },
  { id: 'bonuses-150', label: '+150 бонусов', bonuses: 150, tokens: 0 },
  { id: 'bonuses-200', label: '+200 бонусов', bonuses: 200, tokens: 0 },
  { id: 'bonuses-300', label: '+300 бонусов', bonuses: 300, tokens: 0 },
  { id: 'token', label: '+1 жетон', bonuses: 0, tokens: 1 },
];

export type WheelSpin = {
  number: number;
  segmentIndex: number;
  reward: WheelSegment;
};

export type PromotionResult = {
  channel: PromotionChannel;
  cost: number;
  requests: number;
  lostRequests: number;
};

export type BonusGameState = {
  version: 1;
  bonuses: number;
  tokens: number;
  rounds: number;
  checkInDay: string | null;
  checkInMood: MoodId | null;
  completedScenarios: Partial<Record<ScenarioId, string>>;
  spinCount: number;
  lastSpin: WheelSpin | null;
  promotions: Partial<Record<PromotionChannel, PromotionResult>>;
  today: string;
};

export type BonusGameAction =
  | { action: 'check-in'; mood: MoodId }
  | { action: 'scenario'; scenarioId: ScenarioId; choiceId: string }
  | { action: 'spin'; expectedSpinCount: number }
  | { action: 'promote'; channel: PromotionChannel };
