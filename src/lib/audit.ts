import { insert } from './db';

export function audit(opts: { userId?: number | null; actor: string; action: string; entity?: string; entityId?: string | number | null; details?: unknown; ip?: string | null }) {
  insert(`INSERT INTO audit_log (user_id, actor, action, entity, entity_id, details, ip) VALUES (?,?,?,?,?,?,?)`, [
    opts.userId ?? null,
    opts.actor,
    opts.action,
    opts.entity ?? null,
    opts.entityId != null ? String(opts.entityId) : null,
    opts.details !== undefined ? JSON.stringify(opts.details) : null,
    opts.ip ?? null,
  ]);
}
