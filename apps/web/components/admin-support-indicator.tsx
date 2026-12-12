'use client';
import { useEffect, useState } from 'react';
import { api } from '../lib/client';

export default function AdminSupportIndicator({
  onOpen,
}: {
  onOpen: () => void;
}) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let sequence = 0;
    const refresh = async () => {
      if (document.visibilityState === 'hidden') return;
      const current = ++sequence;
      try {
        const { unreadSupportCount } = await api<{
          unreadSupportCount?: number;
        }>('v1/account/notifications?limit=1');
        if (current === sequence) setCount(unreadSupportCount ?? 0);
      } catch {
        if (current === sequence) setCount(0);
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    window.addEventListener('raui-inbox-read', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      sequence++;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('raui-inbox-read', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return count > 0 ? (
    <p>
      <button type="button" onClick={onOpen}>
        Непрочитанные обращения в поддержку: {count}
      </button>
    </p>
  ) : null;
}
