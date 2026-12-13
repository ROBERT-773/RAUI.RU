import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'РАУИ — недвижимость',
    short_name: 'РАУИ',
    lang: 'ru',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f8fafc',
    theme_color: '#153a5b',
    icons: [
      { src: '/pwa/raui-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/pwa/raui-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
