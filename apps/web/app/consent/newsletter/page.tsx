import type { Metadata } from 'next';
import { headers } from 'next/headers';
import {
  publicPageMeta,
  PublicPageMarkup,
} from '../../../components/public-page-meta';
import Link from 'next/link';
import { site } from '../../../lib/server';
import newsletterConsent from '@raui/config/newsletter-consent.json';
import ConsentDocument from '../consent-document';

const title = 'Согласие на получение новостей и рекламных предложений';

const info = {
  url: site + '/consent/newsletter',
  title: `${title} — РАУИ`,
  description:
    'Какие письма отправляет РАУИ с согласия пользователя и как отключить новости и рекламные предложения в личном кабинете.',
};
export const metadata: Metadata = publicPageMeta(info);

export default async function NewsletterConsentPage() {
  return (
    <ConsentDocument title={title} version={newsletterConsent.version}>
      <PublicPageMarkup
        info={info}
        type="WebPage"
        nonce={(await headers()).get('x-nonce')}
      />
      <h2>На что я соглашаюсь</h2>
      <p>{newsletterConsent.text}</p>
      <p>
        Письма направляются на подтверждённый адрес, для которого я дал
        согласие. Оно предоставляется отдельной галочкой при регистрации либо в
        разделе «Уведомления» личного кабинета. Выбор касается только рекламной
        рассылки. Служебные письма о работе кабинета отправляются по своим
        основаниям.
      </p>
      <h2>Какие данные обрабатываются</h2>
      <p>
        Адрес электронной почты, сведения о подписке и её отзыве. Оператор
        записывает, хранит, проверяет и использует их для отправки рассылки и
        подтверждения выбора. При отправке письма почтовому сервису передаются
        адрес получателя и содержимое письма. Оператор блокирует, удаляет или
        уничтожает данные в предусмотренных законом случаях.
      </p>
      <h2>Срок и отзыв согласия</h2>
      <p>
        Согласие действует до отзыва либо прекращения рассылки. Отозвать его
        можно, сняв галочку в разделе{' '}
        <Link href="/account?tab=notifications">«Уведомления»</Link>, или через
        поддержку по ссылке ниже. При отзыве рассылка по этому согласию
        прекращается. Сведения о выборе и отзыве хранятся, пока это необходимо
        для подтверждения законности обработки и выполнения требований закона.
      </p>
    </ConsentDocument>
  );
}
