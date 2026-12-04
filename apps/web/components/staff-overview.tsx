'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/client';
import StaffNavigation from './staff-navigation';
import StaffMetrics from './staff-metrics';
import styles from './staff-overview.module.css';

interface Identity {
  active: boolean;
  role: string;
  registration_approval_state: string;
  staffReadPermissions?: string[];
}

export default function StaffOverview() {
  const [identity, setIdentity] = useState<Identity>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    api<Identity>('v1/auth/me').then(
      (user) => {
        if (current) setIdentity(user);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  if (failed)
    return (
      <section className="panel">
        <p role="alert">Не удалось загрузить рабочие разделы.</p>
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            setAttempt(attempt + 1);
          }}
        >
          Повторить
        </button>
      </section>
    );
  if (!identity) return <p role="status">Загружаем рабочие разделы…</p>;
  const permissions = identity.staffReadPermissions ?? [];
  const allowed =
    identity.active &&
    identity.registration_approval_state === 'approved' &&
    (identity.role === 'admin' ||
      permissions.some((p) =>
        ['moderation.read', 'registration.read'].includes(p),
      ));
  if (!allowed)
    return <p role="status">Доступ к служебному кабинету не назначен.</p>;

  return (
    <section className={styles.overview}>
      <h1>
        {identity.role === 'admin' ? 'Управление сайтом' : 'Кабинет модератора'}
      </h1>
      <StaffMetrics />
      <StaffNavigation
        role={identity.role}
        staffReadPermissions={permissions}
        grouped
      />
    </section>
  );
}
