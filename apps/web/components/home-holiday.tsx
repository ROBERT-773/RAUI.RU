'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import styles from './home-holiday.module.css';

export type HomeHolidayState = {
  inSeason: boolean;
  seconds: number;
};

const timeLabels = ['дни', 'часы', 'минуты', 'секунды'];
const agencyBenefits = [
  ['Бесплатное размещение', 'Никаких комиссий за лиды.'],
  ['Удобная загрузка', 'Прямая интеграция через XML-фиды.'],
] as const;

export default function HomeHoliday({
  initial,
  starterBalance,
}: {
  initial: HomeHolidayState;
  starterBalance: number | null;
}) {
  const [holiday, setHoliday] = useState(initial);
  const [motionEnabled, setMotionEnabled] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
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
  }, []);

  if (!holiday.inSeason) return null;

  const seconds = holiday.seconds;
  const showCountdown = seconds > 0;
  const time = [
    Math.floor(seconds / 86400),
    Math.floor(seconds / 3600) % 24,
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ];
  const paused = reducedMotion || !motionEnabled;
  const bonus =
    starterBalance && starterBalance > 0
      ? new Intl.NumberFormat('ru-RU').format(starterBalance)
      : null;
  const benefits = bonus
    ? [
        ...agencyBenefits,
        [bonus + ' бонусов на старте', 'Для продвижения ваших объектов.'],
      ]
    : agencyBenefits;

  return (
    <div
      className={
        paused ? styles.campaign + ' ' + styles.still : styles.campaign
      }
    >
      {showCountdown && (
        <section className={styles.offer} aria-labelledby="home-holiday-offer">
          <div className={styles.offerCopy}>
            <h2 id="home-holiday-offer">РАУИ для агентов и агентств</h2>
            <p>
              Присоединяйтесь, пока конкуренты тратят бюджеты на рекламу.
              Площадка, где вам не придется переплачивать.
            </p>
            <ul className={styles.benefits}>
              {benefits.map(([label, description]) => (
                <li key={label}>
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="m8 12 2.5 2.5 5.5-5.5" />
                  </svg>
                  <div>
                    <strong>{label}</strong>
                    <span>{description}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className={styles.offerAside}>
            {bonus !== null && (
              <div className={styles.bonus}>
                <strong>{bonus}</strong>
                <p>бонусов на баланс</p>
              </div>
            )}
            <div className={styles.actions}>
              <Link
                className={styles.join}
                href="/account?action=register&role=agency"
                prefetch={false}
              >
                Подключить агентство
              </Link>
              <Link
                className={styles.publish}
                href="/account/listings/new"
                prefetch={false}
              >
                Разместить объект
              </Link>
            </div>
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
              aria-labelledby="home-holiday-clock"
            >
              {time.map((value, index) => (
                <span className={styles.unit} key={timeLabels[index]}>
                  <strong>{String(value).padStart(2, '0')}</strong>
                  <small>{timeLabels[index]}</small>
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
