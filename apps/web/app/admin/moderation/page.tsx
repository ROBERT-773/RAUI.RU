import type { Metadata } from 'next';
import ModerationWorkbench from '../../../components/moderation-workbench';
import ProfessionalReviewQueue from '../../../components/professional-review-queue';
import StaffTwoFactor from '../../../components/staff-two-factor';
export const metadata: Metadata = {
  title: 'Проверка объявлений и отзывов — RAUI.RU',
  robots: { index: false, follow: false },
};
export default function Page() {
  return (
    <main id="content">
      <StaffTwoFactor>
        <nav className="actions" aria-label="Разделы модерации">
          <a href="#moderation-title">Объявления</a>
          <a href="#professional-reviews">Отзывы о специалистах</a>
        </nav>
        <ModerationWorkbench />
        <ProfessionalReviewQueue />
      </StaffTwoFactor>
    </main>
  );
}
