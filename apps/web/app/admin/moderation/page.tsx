import type { Metadata } from 'next';
import Link from 'next/link';
import ModerationWorkbench from '../../../components/moderation-workbench';
import ProfessionalReviewAppealQueue from '../../../components/professional-review-appeal-queue';
import appealStyles from '../../../components/professional-review-appeal-queue.module.css';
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
          <a
            className={appealStyles.anchor}
            href="#professional-review-appeals"
          >
            Жалобы на отзывы
          </a>
          <Link href="/admin/message-reports">Жалобы на сообщения</Link>
        </nav>
        <ModerationWorkbench />
        <ProfessionalReviewQueue />
        <ProfessionalReviewAppealQueue />
      </StaffTwoFactor>
    </main>
  );
}
