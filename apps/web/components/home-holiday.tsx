'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AccountEntryLink } from './account-entry-link';
import styles from './home-holiday.module.css';

export type HomeHolidayState = {
  inSeason: boolean;
  seconds: number;
};

const plural = new Intl.PluralRules('ru-RU');

function timeUnit(
  value: number,
  short: string,
  [one, few, many]: [string, string, string],
) {
  const form = plural.select(value);
  const word = form === 'one' ? one : form === 'few' ? few : many;
  return { value, short, spoken: `${value} ${word}` };
}

export default function HomeHoliday({
  initial,
}: {
  initial: HomeHolidayState;
}) {
  const [holiday, setHoliday] = useState(initial);
  const [motionEnabled, setMotionEnabled] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (!initial.inSeason) return;
    const newYear = new Date(2027, 0, 1).getTime();
    const seasonEnd = new Date(2027, 0, 11).getTime();
    let timer: ReturnType<typeof setTimeout>;

    function updateClock() {
      clearTimeout(timer);
      const now = Date.now();
      const inSeason = now < seasonEnd;
      const seconds = Math.max(0, Math.ceil((newYear - now) / 1000));
      setHoliday({ inSeason, seconds });
      if (inSeason) {
        timer = setTimeout(
          updateClock,
          seconds > 0 ? 1000 - (now % 1000) : seasonEnd - now,
        );
      }
    }

    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    function updatePreference() {
      setReducedMotion(preference.matches);
    }
    function resume() {
      if (document.visibilityState === 'visible') updateClock();
    }

    timer = setTimeout(updateClock, 0);
    const preferenceTimer = setTimeout(updatePreference, 0);
    preference.addEventListener('change', updatePreference);
    document.addEventListener('visibilitychange', resume);
    return () => {
      clearTimeout(timer);
      clearTimeout(preferenceTimer);
      preference.removeEventListener('change', updatePreference);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [initial.inSeason]);

  if (!holiday.inSeason) return null;

  const seconds = holiday.seconds;
  const showCountdown = seconds > 0;
  const time = [
    timeUnit(Math.floor(seconds / 86400), 'дн.', ['день', 'дня', 'дней']),
    timeUnit(Math.floor(seconds / 3600) % 24, 'ч', ['час', 'часа', 'часов']),
    timeUnit(Math.floor(seconds / 60) % 60, 'мин', [
      'минута',
      'минуты',
      'минут',
    ]),
    timeUnit(seconds % 60, 'с', ['секунда', 'секунды', 'секунд']),
  ];
  const paused = reducedMotion || !motionEnabled;

  return (
    <div
      className={
        paused ? styles.campaign + ' ' + styles.still : styles.campaign
      }
    >
      {showCountdown && (
        <section className={styles.offer} aria-labelledby="home-holiday-offer">
          <div className={styles.offerCopy}>
            <h2 id="home-holiday-offer">Разместите объявление бесплатно</h2>
            <p>
              Подтвердите почту и телефон. После одобрения аккаунта можно
              отправить объявление на модерацию.
            </p>
          </div>
          <div className={styles.actions}>
            <AccountEntryLink
              className={styles.publish}
              href="/account?action=publish"
              intent="publish"
            >
              Разместить объявление
            </AccountEntryLink>
            <Link
              className={styles.join}
              href="/account?action=register"
              prefetch={false}
            >
              Зарегистрироваться
            </Link>
          </div>
        </section>
      )}
      <section
        className={styles.countdown}
        aria-label={
          showCountdown ? 'Новогодний счётчик' : 'Новогоднее оформление'
        }
      >
        {showCountdown && (
          <div>
            <h2 id="home-holiday-clock">До Нового года осталось</h2>
            <div
              className={styles.timer}
              role="timer"
              aria-label={`До Нового года осталось ${time.map((unit) => unit.spoken).join(', ')}`}
            >
              {time.map(({ value, short }) => (
                <span className={styles.unit} key={short} aria-hidden="true">
                  <strong>{String(value).padStart(2, '0')}</strong>
                  <small>{short}</small>
                </span>
              ))}
            </div>
          </div>
        )}
        <div className={styles.scene} aria-hidden="true">
          <Image
            className={styles.frost}
            src="/raui-ded-moroz-hug.webp"
            alt=""
            width={640}
            height={328}
            unoptimized
          />
          <Image
            className={styles.maiden}
            src="/raui-snegurochka-sitting.webp"
            alt=""
            width={259}
            height={640}
            unoptimized
          />
        </div>
        {!reducedMotion && (
          <button
            className={styles.animationToggle}
            type="button"
            aria-pressed={motionEnabled}
            onClick={() => setMotionEnabled((enabled) => !enabled)}
          >
            Анимация
          </button>
        )}
      </section>
    </div>
  );
}
