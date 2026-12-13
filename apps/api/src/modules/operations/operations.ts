import { Controller, Get, Header, Injectable, Module } from '@nestjs/common';
import { AdminOnly } from '../../common/security';
import { Database } from '../database/database';
import { Dependencies } from '../../dependencies';
import { loadConfig } from '../../config';
import { Telemetry } from './telemetry';
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

async function healthBody(
  response: Response,
): Promise<Record<string, unknown> | null> {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16384) return null;
      chunks.push(value);
    }
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return record(body) ? body : null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

const writeBlocks = [
  'index.blocks.read_only',
  'index.blocks.read_only_allow_delete',
  'index.blocks.write',
  'index.blocks.search_only',
];
type SearchStatus = 'ok' | 'unavailable' | 'index_blocked';

export async function searchStatus(
  config: Pick<
    ReturnType<typeof loadConfig>,
    'OPENSEARCH_URL' | 'OPENSEARCH_ALIAS' | 'OPENSEARCH_TOKEN'
  >,
  request: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<SearchStatus> {
  const alias = encodeURIComponent(config.OPENSEARCH_ALIAS);
  const options: RequestInit = {
    redirect: 'error',
    signal: AbortSignal.timeout(2000),
    headers: config.OPENSEARCH_TOKEN
      ? { Authorization: 'Bearer ' + config.OPENSEARCH_TOKEN }
      : {},
  };
  const get = async (path: string) =>
    healthBody(await request(config.OPENSEARCH_URL + path, options));
  try {
    const health = await get(
      '/_cluster/health/' +
        alias +
        '?level=indices&filter_path=status,timed_out,indices.*.status',
    );
    if (
      !health ||
      health.timed_out !== false ||
      (health.status !== 'green' && health.status !== 'yellow') ||
      !record(health.indices)
    )
      return 'unavailable';
    const indices = Object.keys(health.indices);
    if (
      !Object.values(health.indices).every(
        (index) =>
          record(index) &&
          (index.status === 'green' || index.status === 'yellow'),
      )
    )
      return 'unavailable';
    let target = indices[0];
    if (indices.length > 1) {
      const aliases = await get(
        '/_alias/' +
          alias +
          '?filter_path=*.aliases.' +
          alias +
          '.is_write_index',
      );
      const writes = indices.filter((index) => {
        const row = aliases?.[index];
        if (!record(row) || !record(row.aliases)) return false;
        const entry = row.aliases[config.OPENSEARCH_ALIAS];
        return record(entry) && entry.is_write_index === true;
      });
      if (writes.length !== 1) return 'unavailable';
      [target] = writes;
    }
    if (!target) return 'unavailable';
    const settings = await get(
      '/' +
        alias +
        '/_settings/index.blocks.*?flat_settings=true&include_defaults=true',
    );
    const row = settings?.[target];
    if (!record(row) || !record(row.settings) || !record(row.defaults))
      return 'unavailable';
    let verified = true;
    for (const name of writeBlocks) {
      const value = row.settings[name] ?? row.defaults[name];
      if (value === true || value === 'true') return 'index_blocked';
      if (value !== false && value !== 'false') verified = false;
    }
    return verified ? 'ok' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}
export async function searchDiskSpace(
  config: Pick<
    ReturnType<typeof loadConfig>,
    'OPENSEARCH_URL' | 'OPENSEARCH_TOKEN'
  >,
  request: typeof fetch = fetch,
) {
  try {
    const response = await request(
      config.OPENSEARCH_URL +
        '/_nodes/data:true/stats/fs?filter_path=_nodes.failed,nodes.*.fs.data.total_in_bytes,nodes.*.fs.data.available_in_bytes',
      {
        redirect: 'error',
        signal: AbortSignal.timeout(2000),
        headers: config.OPENSEARCH_TOKEN
          ? { Authorization: 'Bearer ' + config.OPENSEARCH_TOKEN }
          : {},
      },
    );
    const body = await healthBody(response);
    if (
      !body ||
      !record(body._nodes) ||
      body._nodes.failed !== 0 ||
      !record(body.nodes)
    )
      return null;
    let minimumFraction = 1,
      minimumBytes = Infinity;
    for (const node of Object.values(body.nodes)) {
      if (
        !record(node) ||
        !record(node.fs) ||
        !Array.isArray(node.fs.data) ||
        !node.fs.data.length
      )
        return null;
      for (const path of node.fs.data) {
        if (!record(path)) return null;
        const total = path.total_in_bytes,
          available = path.available_in_bytes;
        if (
          typeof total !== 'number' ||
          !Number.isSafeInteger(total) ||
          total <= 0 ||
          typeof available !== 'number' ||
          !Number.isSafeInteger(available) ||
          available < 0 ||
          available > total
        )
          return null;
        minimumFraction = Math.min(minimumFraction, available / total);
        minimumBytes = Math.min(minimumBytes, available);
      }
    }
    return Number.isFinite(minimumBytes)
      ? {
          minimumAvailableBytes: minimumBytes,
          minimumAvailableFraction: minimumFraction,
        }
      : null;
  } catch {
    return null;
  }
}
@Injectable()
export class Operations {
  constructor(
    private readonly db: Database,
    private readonly dependencies: Dependencies,
  ) {}
  async snapshot() {
    let dependencies = 'unavailable';
    try {
      await this.dependencies.check();
      dependencies = 'ok';
    } catch {
      /* sanitized dependency status */
    }
    const config = loadConfig();
    const [search, searchDisk] = await Promise.all([
      searchStatus(config),
      searchDiskSpace(config),
    ]);
    const queues = await this.db.rows(`
      SELECT 'media' AS queue,state,count(*)::integer AS count,COALESCE(max(EXTRACT(EPOCH FROM now()-available_at)) FILTER (WHERE state IN ('pending','running')),0)::float AS oldest_seconds FROM media_jobs GROUP BY state
      UNION ALL SELECT 'professional',state,count(*)::integer,COALESCE(max(EXTRACT(EPOCH FROM now()-available_at)) FILTER (WHERE state IN ('pending','running')),0)::float FROM professional_import_jobs GROUP BY state
      UNION ALL SELECT 'notifications',status,count(*)::integer,COALESCE(max(EXTRACT(EPOCH FROM now()-available_at)) FILTER (WHERE status IN ('pending','running')),0)::float FROM notification_deliveries GROUP BY status
      UNION ALL SELECT 'trust',state,count(*)::integer,COALESCE(max(EXTRACT(EPOCH FROM now()-available_at)) FILTER (WHERE state IN ('pending','running')),0)::float FROM trust_jobs GROUP BY state
      UNION ALL SELECT 'search','pending',count(*)::integer,COALESCE(max(EXTRACT(EPOCH FROM now()-enqueued_at)),0)::float FROM search_jobs
      UNION ALL SELECT 'commerce',CASE WHEN dead_at IS NULL THEN 'pending' ELSE 'dead' END,count(*)::integer,COALESCE(max(EXTRACT(EPOCH FROM now()-available_at)) FILTER (WHERE dead_at IS NULL),0)::float FROM commerce_reconciliation_jobs GROUP BY dead_at IS NULL
    `);
    const flags = await this.db.rows(
      "SELECT 'ai' AS domain,code,enabled,version FROM ai_feature_flags UNION ALL SELECT 'commerce',code,enabled,version FROM commerce_feature_flags ORDER BY domain,code",
    );
    const failures = await this.db.rows<{
      ai_fallbacks: number;
      ai_failures: number;
      ai_uncertain: number;
    }>(
      "SELECT count(*) FILTER (WHERE mode='fallback')::integer AS ai_fallbacks,count(*) FILTER (WHERE attempts>0 AND reason='provider_unavailable')::integer AS ai_failures,count(*) FILTER (WHERE unknown_cost_attempts>0)::integer AS ai_uncertain FROM ai_usage WHERE created_at>now()-interval '1 hour'",
    );
    const payments = await this.db.rows<{ failed: number }>(
      "SELECT count(DISTINCT payment_order_id)::integer AS failed FROM commerce_payment_events WHERE to_state='failed' AND from_state IS DISTINCT FROM 'failed' AND created_at>now()-interval '1 hour'",
    );
    return {
      dependencies,
      search,
      searchDisk,
      queues,
      flags,
      failures: {
        ai_fallbacks: failures[0]?.ai_fallbacks ?? 0,
        ai_uncertain: failures[0]?.ai_uncertain ?? 0,
        ai_failures: failures[0]?.ai_failures ?? 0,
        payments: payments[0]?.failed ?? 0,
      },
      process: {
        uptimeSeconds: Math.floor(process.uptime()),
        rssBytes: process.memoryUsage().rss,
      },
    };
  }
}
@AdminOnly()
@Controller('v1/admin/operations')
export class OperationsController {
  constructor(
    private readonly operations: Operations,
    private readonly telemetry: Telemetry,
  ) {}
  @Get() snapshot() {
    return this.operations.snapshot();
  }
  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async metrics() {
    const state = await this.operations.snapshot();
    const lines = [
      this.telemetry.prometheus(),
      '# TYPE raui_dependency_up gauge',
      `raui_dependency_up{dependency="postgres_redis"} ${state.dependencies === 'ok' ? 1 : 0}`,
      `raui_dependency_up{dependency="opensearch"} ${state.search === 'ok' ? 1 : 0}`,
      '# TYPE raui_queue_jobs gauge',
      '# TYPE raui_queue_oldest_seconds gauge',
    ];
    lines.push(
      '# TYPE raui_search_disk_probe_up gauge',
      `raui_search_disk_probe_up ${state.searchDisk ? 1 : 0}`,
    );
    if (state.searchDisk) {
      lines.push(
        '# TYPE raui_search_disk_available_bytes gauge',
        `raui_search_disk_available_bytes ${state.searchDisk.minimumAvailableBytes}`,
        '# TYPE raui_search_disk_available_ratio gauge',
        `raui_search_disk_available_ratio ${state.searchDisk.minimumAvailableFraction}`,
      );
    }
    for (const queue of state.queues) {
      lines.push(
        `raui_queue_jobs{queue="${queue.queue}",state="${queue.state}"} ${queue.count}`,
        `raui_queue_oldest_seconds{queue="${queue.queue}",state="${queue.state}"} ${Math.max(0, Number(queue.oldest_seconds))}`,
      );
    }
    lines.push(
      `# TYPE raui_provider_failures_hour gauge`,
      `raui_ai_fallbacks_hour ${state.failures.ai_fallbacks}`,
      `raui_provider_failures_hour{provider="ai"} ${state.failures.ai_failures}`,
      `raui_provider_failures_hour{provider="ai_uncertain"} ${state.failures.ai_uncertain}`,
      `raui_provider_failures_hour{provider="payment"} ${state.failures.payments}`,
    );
    return lines.join('\n') + '\n';
  }
}
@Module({
  controllers: [OperationsController],
  providers: [Operations, Dependencies, Telemetry],
  exports: [Telemetry],
})
export class OperationsModule {}
