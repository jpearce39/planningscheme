import "server-only";
import type { Queryable } from "@/lib/db";

export async function audit(
  db: Queryable,
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  details: Record<string, unknown> = {},
) {
  await db`insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
           values (${actorId}, ${action}, ${entityType}, ${entityId}, ${db.json(details as never)})`;
}
