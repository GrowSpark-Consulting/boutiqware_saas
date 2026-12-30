import { bigint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from 'uuidv7';

/** Shared column builders. Each call returns fresh builders (never share instances across tables). */
export const pk = () => uuid('id').primaryKey().$defaultFn(() => uuidv7());

export const timestamps = () => ({
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const createdBy = () => text('created_by');
export const deletedAt = () => timestamp('deleted_at', { withTimezone: true });
export const ts = (name: string) => timestamp(name, { withTimezone: true });

/** Money is bigint paise; JS number is exact up to 9e15 paise. */
export const money = (name: string) => bigint(name, { mode: 'number' });

export { uuidv7 };
