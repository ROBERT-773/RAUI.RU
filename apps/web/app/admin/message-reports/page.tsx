import type { Metadata } from 'next';
import MessageReportsWorkbench from '../../../components/message-reports-workbench';
import StaffTwoFactor from '../../../components/staff-two-factor';

export const metadata: Metadata = {
  title: 'Жалобы на сообщения — RAUI.RU',
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main id="content">
      <StaffTwoFactor>
        <MessageReportsWorkbench />
      </StaffTwoFactor>
    </main>
  );
}
