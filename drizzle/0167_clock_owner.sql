ALTER TABLE "clocks" ALTER COLUMN "application_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "clocks" ADD COLUMN "case_kind" text;--> statement-breakpoint
ALTER TABLE "clocks" ADD COLUMN "case_id" uuid;--> statement-breakpoint
ALTER TABLE "clocks" ADD COLUMN "started_by_event_seq" bigint;--> statement-breakpoint
UPDATE "clocks" SET "case_kind" = 'application', "case_id" = "application_id";--> statement-breakpoint
ALTER TABLE "clocks" ALTER COLUMN "case_kind" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "clocks" ALTER COLUMN "case_id" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "clocks_case_idx" ON "clocks" USING btree ("case_kind","case_id");--> statement-breakpoint
ALTER TABLE "clocks" ADD CONSTRAINT "clocks_application_owner_check" CHECK ("clocks"."case_kind" <> 'application' or ("clocks"."application_id" is not null and "clocks"."application_id" = "clocks"."case_id"));