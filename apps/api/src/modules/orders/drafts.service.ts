import { Injectable } from '@nestjs/common';
import { eq, sql, orderDrafts } from '@bw/db';
import { orderCreate, type draftInput, type z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import type { TenantContext } from '../../common/context';
import { AppError, notFound } from '../../common/errors';
import { audit, camelRows, likeTerm, paged } from '../../common/helpers';
import { OrdersService } from './orders.service';

type DraftIn = z.infer<typeof draftInput>;

/** Draft orders: the create-order form saved as JSON, continued, duplicated or converted later. */
@Injectable()
export class DraftsService {
  constructor(
    private readonly dbs: DbService,
    private readonly orders: OrdersService,
  ) {}

  list(ctx: TenantContext, q: { page: number; pageSize: number; search?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const where = sql`true ${q.search ? sql`and (c.name ilike ${likeTerm(q.search)} or c.phone ilike ${likeTerm(q.search)})` : sql``}`;
      const rows = await tx.execute(sql`
        select d.id, d.customer_id, d.progress_percent, d.last_edited_by, d.created_at, d.updated_at,
               c.name customer_name, c.phone customer_phone, c.code customer_code,
               coalesce(jsonb_array_length(case when jsonb_typeof(d.data->'garments') = 'array' then d.data->'garments' end), 0) garment_count,
               d.data->>'deliveryDate' delivery_date
        from order_drafts d left join customers c on c.id = d.customer_id
        where ${where} order by d.updated_at desc
        limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
      const [{ total }] = (
        await tx.execute<{ total: number }>(sql`select count(*)::int total from order_drafts d left join customers c on c.id = d.customer_id where ${where}`)
      ).rows;
      return paged(camelRows(rows.rows), Number(total), q.page, q.pageSize);
    });
  }

  get(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [d] = await tx.select().from(orderDrafts).where(eq(orderDrafts.id, id));
      if (!d) throw notFound('Draft');
      return d;
    });
  }

  create(ctx: TenantContext, b: DraftIn) {
    return this.dbs.tx(ctx, async (tx) => {
      const [d] = await tx
        .insert(orderDrafts)
        .values({ organizationId: ctx.orgId, customerId: b.customerId ?? null, data: b.data, progressPercent: b.progressPercent ?? 0, lastEditedBy: ctx.userName, createdBy: ctx.userId })
        .returning();
      await audit(tx, ctx, 'CREATE', 'order_draft', d!.id, { description: 'Draft order saved' });
      return d!;
    });
  }

  update(ctx: TenantContext, id: string, b: Partial<DraftIn>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [d] = await tx
        .update(orderDrafts)
        .set({
          ...(b.customerId !== undefined ? { customerId: b.customerId } : {}),
          ...(b.data !== undefined ? { data: b.data } : {}),
          ...(b.progressPercent !== undefined ? { progressPercent: b.progressPercent } : {}),
          lastEditedBy: ctx.userName,
        })
        .where(eq(orderDrafts.id, id))
        .returning();
      if (!d) throw notFound('Draft');
      return d;
    });
  }

  remove(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [d] = await tx.delete(orderDrafts).where(eq(orderDrafts.id, id)).returning();
      if (!d) throw notFound('Draft');
      await audit(tx, ctx, 'DELETE', 'order_draft', id, { description: 'Draft order deleted' });
      return { ok: true };
    });
  }

  duplicate(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [d] = await tx.select().from(orderDrafts).where(eq(orderDrafts.id, id));
      if (!d) throw notFound('Draft');
      const [copy] = await tx
        .insert(orderDrafts)
        .values({ organizationId: ctx.orgId, customerId: d.customerId, data: d.data, progressPercent: d.progressPercent, lastEditedBy: ctx.userName, createdBy: ctx.userId })
        .returning();
      await audit(tx, ctx, 'DUPLICATE', 'order_draft', copy!.id, { description: 'Draft order duplicated' });
      return copy!;
    });
  }

  /** Validates the saved form as a full order, creates it (jobs included) and removes the draft, in one transaction. */
  convert(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [d] = await tx.select().from(orderDrafts).where(eq(orderDrafts.id, id)).for('update');
      if (!d) throw notFound('Draft');
      const parsed = orderCreate.safeParse({ ...d.data, customerId: d.customerId ?? (d.data as Record<string, unknown>).customerId });
      if (!parsed.success)
        throw new AppError('DRAFT_INCOMPLETE', 'The draft is not complete yet. Open it and fill in the missing details.', 400, {
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      const order = await this.orders.createInTx(tx, ctx, parsed.data);
      await tx.delete(orderDrafts).where(eq(orderDrafts.id, id));
      return this.orders.detailInTx(tx, order.id);
    });
  }
}
