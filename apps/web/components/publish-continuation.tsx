'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { listingCreationPath } from '../lib/publish-intent';

export default function PublishContinuation() {
  const router = useRouter();
  useEffect(() => router.replace(listingCreationPath), [router]);
  return (
    <p role="status">
      Открываем подачу объявления…{' '}
      <Link href={listingCreationPath}>Открыть форму</Link>
    </p>
  );
}
