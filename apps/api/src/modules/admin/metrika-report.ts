import type { StaffVisitorsReport } from '@raui/types/core';
import metrika from '@raui/config/metrika.json';
import { z } from 'zod';

const report = z.object({
  sampled: z.literal(false),
  contains_sensitive_data: z.literal(false),
  total_rows: z.number().int().min(0).max(2),
  data: z
    .array(
      z.object({
        dimensions: z.tuple([z.object({ name: z.iso.date() })]),
        metrics: z.tuple([z.number().int().nonnegative()]),
      }),
    )
    .max(2),
});

export async function newVisitorsReport(
  token: string | undefined,
  yesterday: string,
  previous: string,
  request: typeof fetch = fetch,
): Promise<StaffVisitorsReport> {
  if (!token) return { status: 'unconfigured' };
  const url = new URL('https://api-metrika.yandex.net/stat/v1/data');
  url.search = new URLSearchParams({
    ids: String(metrika.portalCounter),
    metrics: 'ym:s:newUsers',
    dimensions: 'ym:s:date',
    accuracy: 'full',
    timezone: '+03:00',
    date1: previous,
    date2: yesterday,
    limit: '2',
  }).toString();
  try {
    const response = await request(url, {
      headers: { Authorization: 'OAuth ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return { status: 'unavailable' };
    const data = report.parse(await response.json());
    const counts = new Map<string, number>();
    for (const row of data.data) {
      const day = row.dimensions[0].name;
      if (day !== yesterday && day !== previous)
        return { status: 'unavailable' };
      counts.set(day, row.metrics[0]);
    }
    if (counts.size !== data.total_rows || counts.size !== data.data.length)
      return { status: 'unavailable' };
    return {
      status: 'available',
      counts: {
        yesterday: counts.get(yesterday) ?? 0,
        previous: counts.get(previous) ?? 0,
      },
    };
  } catch {
    return { status: 'unavailable' };
  }
}
