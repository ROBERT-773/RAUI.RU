import { cookies, headers } from 'next/headers';
import { preferredCatalogRegion } from '../lib/region-catalog';
import 'leaflet/dist/leaflet.css';
import './globals.css';
import './site-header.css';
import Link from 'next/link';
import BrandLogo from '../components/brand-logo';
import CompactNavigation from '../components/compact-navigation';
import { analyticsConfig } from '../lib/analytics-config';
import { statisticsDeployment } from '../lib/metrika';
import SiteFooter from '../components/site-footer';
import SiteFrame from '../components/site-frame';
import AccountDocumentGate from '../components/account-document-gate';
import {
  HeaderAccountLinks,
  SiteHeaderTools,
} from '../components/site-header-tools';
import type { Metadata, Viewport } from 'next';
import { Suspense, type ReactNode } from 'react';
import VisitorStatistics from '../components/visitor-statistics';
import { catalogNavigation } from '../lib/catalog-links';
import { catalogRegions } from '../lib/region-catalog';
import { PublicYandexTiles } from '../components/public-yandex-tiles';

export const metadata: Metadata = {
  title: 'RAUI.RU',
  description: 'Портал недвижимости',
  appleWebApp: {
    capable: true,
    title: 'РАУИ',
    statusBarStyle: 'default',
  },
  other: {
    'apple-mobile-web-app-capable': 'yes',
  },
  icons: {
    apple: {
      url: '/pwa/raui-apple-touch.png',
      sizes: '180x180',
    },
  },
};

export const viewport: Viewport = {
  themeColor: '#153a5b',
};

function SectionLinks() {
  return catalogNavigation.map(({ href, label }) => (
    <Link key={href} href={href}>
      {label}
    </Link>
  ));
}

export default async function Layout({ children }: { children: ReactNode }) {
  // Read the request headers so Next applies the CSP nonce to hydration scripts.
  const [requestHeaders, preferences] = await Promise.all([
    headers(),
    cookies(),
  ]);
  const signedIn = preferences.has('raui_session');
  const analytics = analyticsConfig();
  return (
    <html lang="ru">
      <body id="page-top" className="ym-disable-keys">
        <a className="skip" href="#content">
          К содержимому
        </a>
        <SiteFrame
          footer={<SiteFooter />}
          homeFooter={<SiteFooter variant="home" />}
          header={
            <header className="site-header">
              <div className="site-utility-band">
                <div className="site-utility-inner">
                  <SiteHeaderTools
                    signedIn={signedIn}
                    preferred={preferredCatalogRegion(preferences)?.code ?? ''}
                    regions={catalogRegions.map(({ code, name }) => ({
                      code,
                      name,
                    }))}
                  />
                </div>
              </div>
              <div className="site-catalog-row">
                <div className="site-catalog-inner">
                  <a
                    className="site-brand-link"
                    href="/#page-top"
                    aria-label="RAUI.RU — главная"
                  >
                    <BrandLogo />
                  </a>
                  <nav className="site-catalog-links" aria-label="Разделы RAUI">
                    <SectionLinks />
                  </nav>
                  <CompactNavigation>
                    <nav aria-label="Основная навигация">
                      <div className="compact-account-links">
                        <Link href="/search">Недвижимость</Link>
                        <HeaderAccountLinks signedIn={signedIn} />
                      </div>
                      <div className="compact-section-links">
                        <SectionLinks />
                      </div>
                    </nav>
                  </CompactNavigation>
                </div>
              </div>
            </header>
          }
        >
          <PublicYandexTiles
            enabled={Boolean(process.env.YANDEX_MAPS_TILE_KEY?.trim())}
          >
            <AccountDocumentGate>{children}</AccountDocumentGate>
          </PublicYandexTiles>
        </SiteFrame>
        {statisticsDeployment(
          process.env.DEPLOYMENT_ENV,
          process.env.SITE_URL,
        ) && (
          <Suspense fallback={null}>
            <VisitorStatistics
              providers="Яндекс Метрике, VK и Google Analytics"
              counterId={analytics.metrika}
              otherProviders={Boolean(analytics.vk || analytics.ga)}
              nonce={requestHeaders.get('x-nonce') ?? ''}
            />
          </Suspense>
        )}
      </body>
    </html>
  );
}
