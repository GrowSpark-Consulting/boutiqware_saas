import { sql, type Tx } from '@bw/db';

/**
 * Keeps the order's active invoice in step with its payments (paid, due, status and the
 * invoice_payments list). Called after any payment is added, edited or deleted.
 */
export async function syncInvoiceForOrder(tx: Tx, orderId: string): Promise<void> {
  const inv = await tx.execute<{ id: string; organization_id: string; grand_total_paise: number; status: string }>(sql`
    select id, organization_id, grand_total_paise, status from invoices
    where order_id = ${orderId} and status <> 'cancelled' order by created_at desc limit 1 for update`);
  const invoice = inv.rows[0];
  if (!invoice) return;
  await tx.execute(sql`update payments set invoice_id = ${invoice.id} where order_id = ${orderId} and deleted_at is null and invoice_id is null`);
  await tx.execute(sql`delete from invoice_payments where invoice_id = ${invoice.id}`);
  await tx.execute(sql`
    insert into invoice_payments (id, organization_id, invoice_id, payment_id, amount_paise, method, paid_at, created_at, updated_at)
    select gen_random_uuid(), organization_id, ${invoice.id}, id, amount_paise, method, paid_at, now(), now()
    from payments where order_id = ${orderId} and deleted_at is null`);
  await tx.execute(sql`
    update invoices i set
      paid_paise = p.paid,
      due_paise = greatest(i.grand_total_paise - p.paid, 0),
      status = case when i.status = 'draft' then 'draft' when p.paid >= i.grand_total_paise then 'paid' else 'issued' end,
      paid_at = case when p.paid >= i.grand_total_paise then coalesce(i.paid_at, now()) else null end
    from (select coalesce(sum(amount_paise),0)::bigint paid from payments where order_id = ${orderId} and deleted_at is null) p
    where i.id = ${invoice.id}`);
}
