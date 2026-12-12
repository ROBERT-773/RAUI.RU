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
  [
    'Бесплатное размещение',
    'Никаких комиссий за лиды.',
    'M3 11 12 4l9 7M5.5 10v9h13v-9M9 14.5l2 2 4-4',
  ],
  [
    'Удобная загрузка',
    'Прямая интеграция через XML-фиды.',
    'M8 5H5v14h3m8-14h3v14h-3M8 12h8m-3-3 3 3-3 3',
  ],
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
        [
          bonus + ' бонусов на старте',
          'Для продвижения ваших объектов.',
          'M12 3.5 20.5 9 12 20.5 3.5 9 12 3.5ZM3.5 9h17M12 3.5 9 9l3 11.5L15 9l-3-5.5',
        ],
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
          <svg
            className={styles.offerGraphic}
            viewBox="0 0 640 560"
            fill="none"
            aria-hidden="true"
            preserveAspectRatio="xMidYMid slice"
            stroke="currentColor"
          >
            <path
              opacity=".36"
              d="M37 406 302 255l300 134-265 150L37 406Zm40 18 265-151M122 444l265-151m-220 171 265-151M212 484l265-151M256 504l265-151M301 524l265-151M81 381l300 134M125 356l300 134M169 331l300 134M213 306l300 134M257 281l300 134"
            />
            <path
              opacity=".85"
              d="M351 90 430 44l98 44-79 45-98-43Zm0 0v241l98 43 79-45V88m-79 45v241m-79-276v241m19-232v241m20-232v241m20-232v241m39-244v241m20-252v241m20-252v241M177 250l63-36 80 36-63 37-80-37Zm0 0v114l80 36 63-36V250m-63 37v113m-61-142v115m20-107v115m21-105v114m41-115v114m21-126v114"
            />
            <path
              opacity=".58"
              d="M462 299l61-35 77 34-61 36-77-35Zm0 0v121l77 36 61-35V298m-61 36v122m-57-148v122m19-113v122m19-114v122m39-125v123m20-136v124"
            />
          </svg>
          <div className={styles.offerCopy}>
            <h2 id="home-holiday-offer">РАУИ для агентов и агентств</h2>
            <p>
              Присоединяйтесь, пока конкуренты тратят бюджеты на рекламу.
              Площадка, где вам не придется переплачивать.
            </p>
            <ul className={styles.benefits}>
              {benefits.map(([label, description, icon]) => (
                <li key={label}>
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d={icon} />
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
