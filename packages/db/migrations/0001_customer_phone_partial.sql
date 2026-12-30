DROP INDEX "customers_org_phone_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "customers_org_phone_uq" ON "customers" USING btree ("organization_id","phone") WHERE deleted_at is null;