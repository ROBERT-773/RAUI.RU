import type { ReactNode } from 'react';
import { ReviewDraftScope } from '../../../components/professional-review-form';

// Keep only the current profile's draft as Next replaces pages for filter changes.
export default async function ProfessionalLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: ReactNode;
}) {
  const { id } = await params;
  return <ReviewDraftScope key={id}>{children}</ReviewDraftScope>;
}
