import { personStats, sql } from '@bw/db';
import { tenant } from '../db';

/**
 * person_stats for every staff member of a shop: the same counts the staff pages compute live
 * (stages assigned, completed, pending; cancelled jobs excluded). One upsert per shop.
 */
export async function refreshPersonStats(orgId: string): Promise<number> {
  return tenant(orgId, async (tx) => {
    const res = await tx.execute<{ person_id: string; assigned: number; completed: number; pending: number }>(sql`
      select p.id as person_id, coalesce(s.assigned, 0)::int as assigned,
             coalesce(s.completed, 0)::int as completed, coalesce(s.pending, 0)::int as pending
      from people p
      left join (
        select js.person_id,
               count(*) as assigned,
               count(*) filter (where js.state = 'completed') as completed,
               count(*) filter (where js.state <> 'completed') as pending
        from job_stages js
        join jobs j on j.id = js.job_id and j.overall_status <> 'cancelled'
        where js.person_id is not null
        group by js.person_id
      ) s on s.person_id = p.id
      where p.deleted_at is null`);
    if (!res.rows.length) return 0;
    const now = new Date();
    await tx
      .insert(personStats)
      .values(
        res.rows.map((r) => ({
          organizationId: orgId,
          personId: r.person_id,
          assigned: Number(r.assigned),
          completed: Number(r.completed),
          pending: Number(r.pending),
          refreshedAt: now,
        })),
      )
      .onConflictDoUpdate({
        target: personStats.personId,
        set: {
          assigned: sql`excluded.assigned`,
          completed: sql`excluded.completed`,
          pending: sql`excluded.pending`,
          refreshedAt: sql`excluded.refreshed_at`,
        },
      });
    return res.rows.length;
  });
}
