ALTER TABLE "salaries" ALTER COLUMN "status" SET DEFAULT 'unpaid';--> statement-breakpoint
ALTER TABLE "payroll_configs" ADD COLUMN "min_overtime_threshold" numeric DEFAULT 0.5 NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_configs" ADD COLUMN "max_overtime_per_day" numeric DEFAULT 4 NOT NULL;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD COLUMN "type" text DEFAULT 'payroll_salary' NOT NULL;--> statement-breakpoint
ALTER TABLE "salary_payments" ADD COLUMN "ref_number" text;