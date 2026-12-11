'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { promotionTariffsPath } from '../lib/promotion-tariffs';
import styles from './home-holiday.module.css';

export type HomeHolidayState = {
  inSeason: boolean;
  seconds: number;
};

const timeLabels = ['дни', 'часы', 'минуты', 'секунды'];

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

  return (
    <div
      className={
        paused ? styles.campaign + ' ' + styles.still : styles.campaign
      }
    >
      {showCountdown && (
        <section className={styles.offer} aria-labelledby="home-holiday-offer">
          <div className={styles.offerCopy}>
            <h2 id="home-holiday-offer">Присоединяйтесь к РАУИ</h2>
            <p>Подавайте объявления о продаже и аренде бесплатно.</p>
            <div className={styles.actions}>
              <Link
                className={styles.join}
                href="/account?action=register"
                prefetch={false}
              >
                Зарегистрироваться
              </Link>
              <Link
                className={styles.publish}
                href="/account/listings/new"
                prefetch={false}
              >
                Разместить объявление
              </Link>
            </div>
          </div>
          {starterBalance !== null && starterBalance > 0 && (
            <div className={styles.bonus}>
              <strong>
                {new Intl.NumberFormat('ru-RU').format(starterBalance)}
              </strong>
              <p>бонусов на баланс после подтверждения кабинета размещения</p>
              <Link href={promotionTariffsPath} prefetch={false}>
                Как использовать бонусы
              </Link>
            </div>
          )}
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
