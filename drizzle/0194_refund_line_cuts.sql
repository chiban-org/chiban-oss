ALTER TABLE "town_payables" DROP CONSTRAINT "town_payables_amounts_check";--> statement-breakpoint
ALTER TABLE "refund_settlements" ADD COLUMN "line_cuts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "town_payables" ADD COLUMN "line_cuts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "town_payables" ADD CONSTRAINT "town_payables_amounts_check" CHECK ("town_payables"."principal_cents" >= 0 and "town_payables"."ledger_refundable_cents" between 0 and "town_payables"."principal_cents");