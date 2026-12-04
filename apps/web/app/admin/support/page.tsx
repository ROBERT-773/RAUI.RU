import AdminSupport from '../../../components/admin-support';
import StaffTwoFactor from '../../../components/staff-two-factor';
export const metadata = {
  title: 'Обращения в поддержку',
  robots: { index: false, follow: false },
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ ticket?: string | string[] }>;
}) {
  const { ticket } = await searchParams;
  const ticketId = Array.isArray(ticket) ? '' : ticket;
  return (
    <main id="content">
      <StaffTwoFactor>
        <AdminSupport key={ticketId ?? 'queue'} ticketId={ticketId} />
      </StaffTwoFactor>
    </main>
  );
}
