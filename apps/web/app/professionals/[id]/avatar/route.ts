import { publicProfessional } from '../../../../lib/server';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const profile = await publicProfessional((await params).id);
  const headers = { 'Cache-Control': 'no-store' };
  if (!profile) return new Response(null, { status: 404, headers });

  // Only letters and digits from the public name may enter the SVG.
  const initials =
    profile.name
      .toUpperCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join('') || 'Р';
  const color = profile.kind === 'agent' ? '#07537b' : '#284967';
  return new Response(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
       <circle cx="48" cy="48" r="48" fill="${color}"/>
       <text x="48" y="61" text-anchor="middle" font-size="36" font-weight="600" font-family="sans-serif" fill="#fff">${initials}</text>
     </svg>`,
    {
      headers: {
        ...headers,
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}
