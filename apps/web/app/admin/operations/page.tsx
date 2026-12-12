import StaffOperations from '../../../components/staff-operations';
import StaffTwoFactor from '../../../components/staff-two-factor';

export const metadata = {
  title: 'Состояние сайта — РАУИ',
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main id="content">
      <StaffTwoFactor>
        <StaffOperations />
      </StaffTwoFactor>
    </main>
  );
}
