import type { Metadata } from 'next';
import Link from 'next/link';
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
          <Link href="/admin/moderation">Объявления</Link>
          <a href="#professional-reviews">Отзывы о специалистах</a>
          <a
            className={appealStyles.anchor}
            href="#professional-review-appeals"
          >
            Жалобы на отзывы
          </a>
          <Link href="/admin/message-reports">Жалобы на сообщения</Link>
        </nav>
        <h1>Отзывы и жалобы на отзывы</h1>
        <ProfessionalReviewQueue />
        <ProfessionalReviewAppealQueue />
      </StaffTwoFactor>
    </main>
  );
}
