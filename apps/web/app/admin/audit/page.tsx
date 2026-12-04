import type { Metadata } from 'next';
import AdminAudit from '../../../components/admin-audit';
import StaffTwoFactor from '../../../components/staff-two-factor';
export const metadata: Metadata = {
  title: 'Журнал действий — RAUI.RU',
  robots: { index: false, follow: false },
};
export default function Page() {
  return (
    <main id="content">
      <StaffTwoFactor>
        <AdminAudit />
      </StaffTwoFactor>
    </main>
  );
}
