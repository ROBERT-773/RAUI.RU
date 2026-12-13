import type { Metadata } from 'next';
import StaffOverview from '../../components/staff-overview';
import StaffTwoFactor from '../../components/staff-two-factor';

export const metadata: Metadata = {
  title: 'Управление сайтом — РАУИ',
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main id="content">
      <StaffTwoFactor serviceEntry>
        <StaffOverview />
      </StaffTwoFactor>
    </main>
  );
}
