export const auditUuid =
  '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const uuid = new RegExp('^' + auditUuid + '$');
const eventCode = /^[a-z][a-z0-9_.-]{0,99}$/;
const objectTypes = new Set([
  'listing',
  'property',
  'organization',
  'media',
  'feed',
]);

export function validAuditQuery(query: URLSearchParams) {
  return Array.from(query).every(
    ([key, value]) =>
      query.getAll(key).length === 1 &&
      ((key === 'entityId' && uuid.test(value)) ||
        (key === 'after' &&
          /^(0|[1-9][0-9]*)$/.test(value) &&
          Number.isSafeInteger(Number(value)))),
  );
}

export type AuditEvent = {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string | null;
  system: boolean;
};

export function browserAuditEvents(rows: unknown): AuditEvent[] {
  if (!Array.isArray(rows) || rows.length > 100)
    throw new Error('Invalid audit page');
  return rows.map((row) => {
    if (
      !row ||
      typeof row.id !== 'string' ||
      !/^[1-9][0-9]*$/.test(row.id) ||
      typeof row.created_at !== 'string' ||
      !Number.isFinite(Date.parse(row.created_at))
    )
      throw new Error('Invalid audit event');
    return {
      id: row.id,
      createdAt: new Date(row.created_at).toISOString(),
      action:
        typeof row.action === 'string' && eventCode.test(row.action)
          ? row.action
          : 'other',
      entityType:
        typeof row.entity_type === 'string' && eventCode.test(row.entity_type)
          ? row.entity_type
          : 'other',
      entityId:
        objectTypes.has(row.entity_type) &&
        typeof row.entity_id === 'string' &&
        uuid.test(row.entity_id)
          ? row.entity_id
          : null,
      system: row.actor_id === null,
    };
  });
}
