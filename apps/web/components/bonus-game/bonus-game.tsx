'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Check,
  ChevronRight,
  Coins,
  Compass,
  Handshake,
  Info,
  PhoneOff,
  Play,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Target,
  Ticket,
  TrendingUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, ApiError } from '../../lib/client';
import { feedbackIdentityEvent } from '../../lib/feedback-draft';
import { createGameAudio } from './audio';
import {
  CHECK_IN_MOODS,
  DAILY_BONUS,
  PROMOTION_COST,
  SCENARIOS,
  WHEEL_SEGMENTS,
  type BonusGameAction,
  type BonusGameState,
} from './game';
import mascot from './mascot.webp';
import './bonus-game.css';

const number = new Intl.NumberFormat('ru-RU');
const scenarioIcons = {
  tourist: Compass,
  bargainer: Handshake,
  'number-hunter': PhoneOff,
};

type GameIdentity = { profileName: string | null; userId: string };
type GameProblem = { message: string; signIn?: boolean };

const endpoint = 'v1/account/bonus-game';
const serverSnapshot = () => false;

export function BonusGame(props: GameIdentity) {
  return <Game key={props.userId} {...props} />;
}

function subscribeToStorage(notify: () => void) {
  window.addEventListener('storage', notify);
  return () => window.removeEventListener('storage', notify);
}

function readSoundPreference(key: string) {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function gameProblem(error: unknown): GameProblem {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return {
        message: 'Сессия истекла. Войдите в кабинет, чтобы продолжить.',
        signIn: true,
      };
    }
    if (error.status === 429 || error.status === 428)
      return { message: error.message };
  }
  return {
    message: 'Не удалось загрузить игровой прогресс. Попробуйте ещё раз.',
  };
}

function Confetti() {
  const hues = ['#eecd82', '#fff1bb', '#a8b7fd', '#f4a874'];
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 28 }, (_, index) => {
        const angle = (index / 28) * 2 * Math.PI;
        const radius = 110 + (index % 7) * 23;
        const style = {
          '--confetti-x': `${Math.cos(angle) * radius}px`,
          '--confetti-y': `${Math.sin(angle) * radius + 24}px`,
          '--confetti-tilt': `${100 + index * 29}deg`,
          '--confetti-color': hues[index % hues.length],
          '--confetti-delay': `${(index % 5) * 32}ms`,
        } as CSSProperties;
        return <i key={index} style={style} />;
      })}
    </div>
  );
}

function Wheel({
  angle,
  spinning,
  restrained,
  jackpot,
  onStop,
}: {
  angle: number;
  spinning: boolean;
  restrained: boolean;
  jackpot: boolean;
  onStop: () => void;
}) {
  const transition = {
    duration: restrained ? 0.14 : 3.25,
    ease: [0.12, 0.72, 0.1, 1] as const,
  };
  return (
    <div className="wheel-field" aria-hidden="true" data-jackpot={jackpot}>
      <div className="wheel-platform">
        <div className="wheel-rim" />
        {Array.from({ length: 18 }, (_, index) => (
          <i
            className="rim-light"
            key={index}
            style={{ '--rim-angle': `${index * 20}deg` } as CSSProperties}
          />
        ))}
        <motion.div
          className="wheel-disc"
          initial={false}
          animate={{ rotate: angle }}
          transition={transition}
          onAnimationComplete={onStop}
        >
          {WHEEL_SEGMENTS.map((reward, index) => (
            <div
              className="wheel-value"
              data-prize={reward.bonuses >= 300}
              key={reward.id}
              style={
                {
                  '--sector': `${index * 60}deg`,
                  '--sector-reverse': `${-index * 60}deg`,
                } as CSSProperties
              }
            >
              <motion.span
                className="wheel-reading"
                animate={{ rotate: -angle }}
                transition={transition}
                initial={false}
              >
                {reward.tokens > 0 ? (
                  <Ticket size={21} strokeWidth={1.8} />
                ) : (
                  <Coins size={19} strokeWidth={1.65} />
                )}
                {reward.tokens > 0 ? `+${reward.tokens}` : reward.bonuses}
              </motion.span>
            </div>
          ))}
        </motion.div>
        <div className="wheel-pin" />
        <div className="wheel-hub" data-spinning={spinning}>
          <Sparkles size={26} strokeWidth={1.55} />
        </div>
      </div>
      {jackpot && !restrained && <Confetti />}
    </div>
  );
}

function Game({ userId, profileName }: GameIdentity) {
  const [game, setGame] = useState<BonusGameState | null>(null);
  const latest = useRef(game);
  const mounted = useRef(false);
  const audio = useRef<ReturnType<typeof createGameAudio> | null>(null);
  const spinningRef = useRef(false);
  const requestPending = useRef(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const [problem, setProblem] = useState<GameProblem | null>(null);
  const [pending, setPending] = useState<BonusGameAction['action'] | null>(
    null,
  );
  const soundKey = `raui.bonus-game-sound:${userId}`;
  const preferredSound = useSyncExternalStore(
    subscribeToStorage,
    () => readSoundPreference(soundKey),
    serverSnapshot,
  );
  const [soundChoice, setSoundChoice] = useState<boolean | null>(null);
  const sound = soundChoice ?? preferredSound;
  const [spinning, setSpinning] = useState(false);
  const [walletBeforeSpin, setWalletBeforeSpin] = useState(0);
  const [angle, setAngle] = useState(0);
  const [jackpot, setJackpot] = useState(false);
  const [selectedCase, setSelectedCase] = useState<
    (typeof SCENARIOS)[number]['id'] | null
  >(null);
  const [message, setMessage] = useState('');
  const [promotionNote, setPromotionNote] = useState('');
  const restrained = Boolean(useReducedMotion());
  const loading = game === null && !problem;
  const locked = !game || pending !== null || spinning;
  const tokens = game?.tokens ?? 0;
  const bonuses = game?.bonuses ?? 0;
  const completedScenarios = game?.completedScenarios ?? {};
  const promotions = game?.promotions ?? {};
  const mood =
    game && game.checkInDay === game.today
      ? CHECK_IN_MOODS.find((option) => option.id === game.checkInMood)
      : undefined;
  const currentCase = SCENARIOS.find(
    (scenario) => scenario.id === selectedCase,
  );
  const selectedChoice = currentCase?.choices.find(
    (choice) => choice.id === completedScenarios[currentCase.id],
  );
  const completed = Object.keys(completedScenarios).length;
  const needsToken = game !== null && tokens === 0 && !spinning;
  const casesAvailable = completed < SCENARIOS.length;
  const displayedWallet = spinning ? walletBeforeSpin : bonuses;
  const spinReward = spinning ? null : game?.lastSpin?.reward;
  const name = profileName?.trim();

  useEffect(() => {
    mounted.current = true;
    function refreshSession() {
      mounted.current = false;
      latest.current = null;
      audio.current?.dispose();
      setGame(null);
      // The server page rechecks the signed-in profile after an identity change.
      window.location.reload();
    }
    function changedInAnotherTab(event: StorageEvent) {
      if (event.key === feedbackIdentityEvent) refreshSession();
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) refreshSession();
    }
    window.addEventListener('raui-session-changed', refreshSession);
    window.addEventListener('storage', changedInAnotherTab);
    window.addEventListener('pageshow', restored);
    return () => {
      mounted.current = false;
      audio.current?.dispose();
      audio.current = null;
      window.removeEventListener('raui-session-changed', refreshSession);
      window.removeEventListener('storage', changedInAnotherTab);
      window.removeEventListener('pageshow', restored);
    };
  }, []);
  useEffect(() => {
    let active = true;
    void api<BonusGameState>(endpoint).then(
      (next) => {
        if (!active || !mounted.current) return;
        latest.current = next;
        setAngle(-(next.lastSpin?.segmentIndex ?? 0) * 60);
        setGame(next);
      },
      (error: unknown) => {
        if (active && mounted.current) setProblem(gameProblem(error));
      },
    );
    return () => {
      active = false;
    };
  }, [loadVersion]);
  useEffect(() => {
    if (!jackpot) return;
    const timer = window.setTimeout(() => setJackpot(false), 3500);
    return () => window.clearTimeout(timer);
  }, [jackpot]);

  async function submit(
    action: BonusGameAction,
    onSuccess: (next: BonusGameState, previous: BonusGameState) => void,
  ) {
    const previous = latest.current;
    if (!previous || requestPending.current || spinningRef.current) return;
    requestPending.current = true;
    setPending(action.action);
    setProblem(null);
    soundEffect('click');
    try {
      const next = await api<BonusGameState>(endpoint, 'POST', action, {
        requireSession: true,
      });
      if (!mounted.current) return;
      latest.current = next;
      setGame(next);
      onSuccess(next, previous);
    } catch (error) {
      if (!mounted.current) return;
      const failure = gameProblem(error);
      if (failure.signIn) {
        latest.current = null;
        setGame(null);
      }
      setProblem(failure);
    } finally {
      requestPending.current = false;
      if (mounted.current) setPending(null);
    }
  }

  function soundEffect(kind: 'click' | 'jackpot') {
    if (!sound) return;
    const player = (audio.current ??= createGameAudio());
    void player.start().then((started) => {
      if (started && mounted.current) player[kind]();
    });
  }

  function rememberSound(enabled: boolean) {
    setSoundChoice(enabled);
    try {
      window.localStorage.setItem(soundKey, enabled ? '1' : '0');
    } catch {
      // The sound preference still applies for this visit.
    }
  }

  function toggleSound() {
    if (sound) {
      audio.current?.stop();
      rememberSound(false);
      return;
    }
    const player = (audio.current ??= createGameAudio());
    void player.start().then((started) => {
      if (!mounted.current) return;
      if (!started) {
        setMessage('На этом устройстве звук недоступен.');
        return;
      }
      rememberSound(true);
      player.click();
    });
  }

  function chooseMood(id: (typeof CHECK_IN_MOODS)[number]['id']) {
    void submit({ action: 'check-in', mood: id }, (next) => {
      if (next.checkInDay === next.today)
        setMessage('Ежедневный бонус получен.');
    });
  }

  function chooseReply(id: string) {
    if (!currentCase) return;
    void submit(
      { action: 'scenario', scenarioId: currentCase.id, choiceId: id },
      (next) => {
        if (next.completedScenarios[currentCase.id])
          setMessage('Кейс завершён.');
      },
    );
  }

  function startSpin() {
    const previous = latest.current;
    if (!previous) return;
    void submit(
      { action: 'spin', expectedSpinCount: previous.spinCount },
      (next) => {
        const spin = next.lastSpin;
        if (!spin || next.spinCount <= previous.spinCount) return;
        spinningRef.current = true;
        setSpinning(true);
        setJackpot(false);
        setWalletBeforeSpin(previous.bonuses);
        setMessage('Колесо вращается.');
        setAngle((past) => {
          const target = -spin.segmentIndex * 60;
          const remaining = (((target - past) % 360) + 360) % 360;
          return past + 360 * (restrained ? 1 : 5) + remaining;
        });
      },
    );
  }

  function finishSpin() {
    if (!spinningRef.current) return;
    spinningRef.current = false;
    setSpinning(false);
    const reward = latest.current?.lastSpin?.reward;
    if (!reward) return;
    const wonJackpot = reward.bonuses >= 300;
    setJackpot(wonJackpot);
    setMessage(`${wonJackpot ? 'Джекпот! ' : ''}Награда: ${reward.label}.`);
    soundEffect(wonJackpot ? 'jackpot' : 'click');
  }

  function runAd(channel: 'raui' | 'other') {
    void submit({ action: 'promote', channel }, (next) => {
      const result = next.promotions[channel];
      if (!result) {
        setPromotionNote(
          'Пополните игровой баланс, пройдя кейс или выиграв бонусы.',
        );
        return;
      }
      setPromotionNote(
        channel === 'raui'
          ? 'Симуляция продвижения в РАУИ завершена.'
          : 'Эксперимент с другой площадкой завершён.',
      );
      setMessage(`В рекламном кейсе получено ${result.requests} обращений.`);
    });
  }

  return (
    <div className="raui-bonus-game">
      <div className="background-lines" aria-hidden="true" />
      <header className="topbar" id="game-top">
        <div className="shell topbar-inner">
          <Link
            className="brand"
            href="/account"
            aria-label="Вернуться в кабинет"
          >
            <span className="brand-mark">
              <ArrowLeft aria-hidden="true" size={20} strokeWidth={1.65} />
            </span>
            <span className="brand-word">РАУИ</span>
            <span className="brand-context">В кабинет</span>
          </Link>
          <div className="header-actions">
            <a
              className="wallet"
              href="#promotion"
              aria-label={
                game
                  ? `Демобаланс: ${displayedWallet} бонусов`
                  : 'Игровой баланс'
              }
            >
              <Coins size={19} aria-hidden="true" />
              <span>
                <strong>{game ? number.format(displayedWallet) : '—'}</strong>
                <small>игровых бонусов</small>
              </span>
            </a>
            <button
              type="button"
              className="icon-button sound"
              onClick={toggleSound}
              aria-pressed={sound}
              aria-label={sound ? 'Выключить звук' : 'Включить звук'}
            >
              {sound ? (
                <Volume2 size={20} aria-hidden="true" />
              ) : (
                <VolumeX size={20} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="shell game-main" id="content">
        <p className="live sr-only" aria-live="polite" role="status">
          {message}
        </p>
        <div className="hero-intro">
          <div>
            <p className="hero-kicker">
              <span /> Симулятор риелтора
            </p>
            <h1>
              Бонусный <em>Джекпот</em> РАУИ
            </h1>
            <p>
              Разбирайте ситуации с клиентами, выигрывайте бонусы и продвигайте
              демообъект.
            </p>
          </div>
          <a className="jump-link" href="#cases">
            К кейсам <ArrowDown size={16} aria-hidden="true" />
          </a>
        </div>
        {loading && (
          <p className="game-notice" role="status">
            Загружаем игровой прогресс…
          </p>
        )}
        {problem && (
          <div className="game-notice" role="alert">
            <span>{problem.message}</span>
            {problem.signIn ? (
              <Link href="/account?action=bonus-game">Войти</Link>
            ) : !game ? (
              <button
                type="button"
                onClick={() => {
                  setProblem(null);
                  setLoadVersion((version) => version + 1);
                }}
              >
                Повторить
              </button>
            ) : null}
          </div>
        )}

        <div className="play-grid" aria-busy={loading}>
          <section className="stage wheel-stage" aria-labelledby="wheel-title">
            <div className="wheel-copy">
              <div className="stage-mark">
                <Ticket size={16} aria-hidden="true" />{' '}
                {game ? number.format(tokens) : '—'} жет.
              </div>
              <h2 id="wheel-title">Колесо удачи</h2>
              <p>Сектор с 300 бонусами приносит джекпот.</p>
              <motion.button
                type="button"
                className="gold-button"
                onClick={startSpin}
                {...(!restrained && { whileTap: { scale: 0.96 } })}
                disabled={locked || tokens === 0}
              >
                {spinning ? (
                  <RotateCw size={17} aria-hidden="true" />
                ) : (
                  <Play size={16} aria-hidden="true" />
                )}
                {spinning
                  ? 'Колесо вращается'
                  : pending === 'spin'
                    ? 'Запускаем колесо…'
                    : 'Крутить колесо'}
              </motion.button>
              {!needsToken && <small>1 жетон за вращение</small>}
              {needsToken && casesAvailable && (
                <a className="get-ticket" href="#cases">
                  Получить жетон за кейс{' '}
                  <ChevronRight size={14} aria-hidden="true" />
                </a>
              )}
              {needsToken && !casesAvailable && mood && (
                <small>Новый жетон завтра</small>
              )}
              {needsToken && !casesAvailable && !mood && (
                <a className="get-ticket" href="#checkin-title">
                  Получить ежедневный жетон{' '}
                  <ChevronRight size={14} aria-hidden="true" />
                </a>
              )}
              <AnimatePresence initial={false} mode="wait">
                {spinReward && (
                  <motion.div
                    className="reward"
                    data-jackpot={spinReward.bonuses >= 300}
                    key={game?.spinCount}
                    initial={{ opacity: 0, y: restrained ? 0 : 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                  >
                    <Sparkles size={16} aria-hidden="true" />
                    <span>
                      {spinReward.bonuses >= 300 && <strong>ДЖЕКПОТ! </strong>}
                      {spinReward.label}
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            <Wheel
              angle={angle}
              spinning={spinning}
              restrained={restrained}
              jackpot={jackpot}
              onStop={finishSpin}
            />
          </section>

          <section className="stage checkin" aria-labelledby="checkin-title">
            <div className="mascot-area">
              <div className="mascot-light" aria-hidden="true" />
              <Image src={mascot} width={512} height={512} alt="" unoptimized />
              <div className="checkin-top">
                <div className="stage-mark">
                  <Sparkles size={15} aria-hidden="true" /> Ежедневный бонус
                </div>
                <h2 id="checkin-title">
                  {name ? `Привет, ${name}!` : 'Привет!'}
                </h2>
              </div>
            </div>
            <div className="checkin-body">
              {mood ? (
                <div className="checkin-done">
                  <span className="bonus-status">
                    <BadgeCheck size={17} aria-hidden="true" /> +{DAILY_BONUS}{' '}
                    бонусов сегодня
                  </span>
                  <p>{mood.reply}</p>
                </div>
              ) : (
                <>
                  <p className="mascot-question">Как прошёл день?</p>
                  <div className="moods">
                    {CHECK_IN_MOODS.map((option) => (
                      <motion.button
                        type="button"
                        className="mood"
                        key={option.id}
                        onClick={() => chooseMood(option.id)}
                        disabled={locked}
                        {...(!restrained && { whileTap: { scale: 0.98 } })}
                      >
                        {option.label}
                        <ChevronRight size={15} aria-hidden="true" />
                      </motion.button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>
        </div>

        <aside className="disclaimer" aria-label="Правила бонусов">
          <ShieldCheck size={19} aria-hidden="true" />
          <div>
            <strong>Игровые бонусы не являются денежными средствами.</strong>
            <p>
              Бонусы можно потратить на симуляцию продвижения демообъекта.
              Прогресс сохраняется в вашем аккаунте.
            </p>
          </div>
        </aside>

        <section
          className="cases-section"
          id="cases"
          aria-labelledby="cases-title"
        >
          <div className="section-header">
            <div>
              <h2 id="cases-title">Кейсы из жизни</h2>
              <p>Выберите ответ клиенту и сохраните свою комиссию.</p>
            </div>
            <span className="progress">
              <Check size={16} aria-hidden="true" /> {completed} из{' '}
              {SCENARIOS.length} пройдено
            </span>
          </div>
          <div className="case-grid">
            {SCENARIOS.map((scenario) => {
              const Icon = scenarioIcons[scenario.id];
              return (
                <motion.button
                  type="button"
                  className="case-card"
                  key={scenario.id}
                  data-tone={scenario.id}
                  aria-label={scenario.title}
                  aria-pressed={selectedCase === scenario.id}
                  aria-controls={
                    selectedCase === scenario.id ? 'case-detail' : undefined
                  }
                  disabled={!game}
                  onClick={() => {
                    setSelectedCase(scenario.id);
                    soundEffect('click');
                  }}
                  {...(!restrained && { whileTap: { scale: 0.98 } })}
                >
                  <span className="case-mark">
                    <Icon size={22} strokeWidth={1.7} aria-hidden="true" />
                  </span>
                  <span className="case-copy">
                    <strong>{scenario.title}</strong>
                    <small>{scenario.description}</small>
                  </span>
                  {completedScenarios[scenario.id] ? (
                    <Check className="case-end" size={17} aria-hidden="true" />
                  ) : (
                    <ChevronRight
                      className="case-end"
                      size={17}
                      aria-hidden="true"
                    />
                  )}
                </motion.button>
              );
            })}
          </div>
          <AnimatePresence initial={false} mode="wait">
            {currentCase && (
              <motion.section
                className="case-detail"
                id="case-detail"
                key={currentCase.id}
                aria-label={`Кейс: ${currentCase.title}`}
                initial={{ opacity: 0, y: restrained ? 0 : 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <div>
                  <h3>{currentCase.title}</h3>
                  <blockquote>«{currentCase.quote}»</blockquote>
                </div>
                {selectedChoice ? (
                  <div className="case-result">
                    <strong>
                      <BadgeCheck size={18} aria-hidden="true" /> Кейс завершён
                    </strong>
                    <p>{selectedChoice.reply}</p>
                    <p className="case-reward">
                      +{selectedChoice.bonuses} бонусов · +
                      {selectedChoice.tokens} жет.
                    </p>
                  </div>
                ) : (
                  <div className="case-options">
                    {currentCase.choices.map((choice) => (
                      <button
                        type="button"
                        key={choice.id}
                        disabled={locked}
                        onClick={() => chooseReply(choice.id)}
                      >
                        {choice.label}
                        <ArrowRight size={17} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
              </motion.section>
            )}
          </AnimatePresence>
        </section>

        <section
          className="promotion-section"
          id="promotion"
          aria-labelledby="promotion-title"
        >
          <div className="section-header">
            <div>
              <h2 id="promotion-title">Рекламный бюджет</h2>
              <p>
                Сравните, сколько обращений приносит одинаковый бюджет в двух
                игровых сценариях.
              </p>
            </div>
            <span className="progress">
              <Target size={17} aria-hidden="true" /> {PROMOTION_COST} бонусов
              на запуск
            </span>
          </div>
          <div className="promotion-grid">
            <article className="promo-card promo-raui">
              <span className="case-mark">
                <TrendingUp size={22} aria-hidden="true" />
              </span>
              <div>
                <h3>Продвижение в РАУИ</h3>
                <p>Усильте выдачу демообъекта и откройте следующий этап.</p>
              </div>
              {promotions.raui ? (
                <div className="promo-result">
                  <strong>{promotions.raui.requests} обращений</strong>
                  <small>×2 к другому сценарию. Доступна подборка заявок</small>
                </div>
              ) : (
                <button
                  className="promo-action"
                  type="button"
                  disabled={locked || bonuses < PROMOTION_COST}
                  onClick={() => runAd('raui')}
                >
                  Смоделировать продвижение РАУИ{' '}
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              )}
            </article>
            <article className="promo-card promo-other">
              <span className="case-mark">
                <Target size={21} aria-hidden="true" />
              </span>
              <div>
                <h3>Другая площадка</h3>
                <p>
                  Проверьте, как тот же бюджет сработает без специальных
                  условий.
                </p>
              </div>
              {promotions.other ? (
                <div className="promo-result">
                  <strong>{promotions.other.requests} обращения</strong>
                  <small>
                    {promotions.other.lostRequests} обращений потеряно
                  </small>
                </div>
              ) : (
                <button
                  className="promo-action"
                  type="button"
                  disabled={locked || bonuses < PROMOTION_COST}
                  onClick={() => runAd('other')}
                >
                  Сравнить с другой площадкой{' '}
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              )}
            </article>
          </div>
          {promotions.raui && (
            <details className="unlocked">
              <summary>
                <Sparkles size={17} aria-hidden="true" /> Заявки по демообъекту{' '}
                <ChevronRight size={16} aria-hidden="true" />
              </summary>
              <ul>
                <li>Показ квартиры вечером</li>
                <li>Запрос планировки и видео</li>
                <li>Проверка условий ипотеки</li>
                <li>Просьба прислать документы</li>
                <li>Показ в выходные</li>
                <li>Запрос об условиях сделки</li>
              </ul>
            </details>
          )}
          {promotionNote && (
            <p className="note" role="status">
              {promotionNote}
            </p>
          )}
          {game &&
            bonuses < PROMOTION_COST &&
            !(promotions.raui && promotions.other) && (
              <p className="note">
                <Info size={15} aria-hidden="true" /> Пополните игровой баланс,
                пройдя кейс или выиграв бонусы.
              </p>
            )}
        </section>
      </main>
    </div>
  );
}
