ALTER TABLE "operation_of_law_outcomes" ADD COLUMN "legal_effective_on" date;--> statement-breakpoint
ALTER TABLE "operation_of_law_outcomes" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "operation_of_law_outcomes" ADD COLUMN "superseded_by" uuid;