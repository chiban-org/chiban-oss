UPDATE hearings SET case_kind = 'application', case_id = application_id;--> statement-breakpoint
ALTER TABLE "hearings" ALTER COLUMN "case_kind" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "hearings" ALTER COLUMN "case_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "hearings" ADD CONSTRAINT "hearings_application_owner_ck" CHECK ("hearings"."case_kind" <> 'application' OR ("hearings"."application_id" IS NOT NULL AND "hearings"."application_id" = "hearings"."case_id"));--> statement-breakpoint
UPDATE notice_sets SET owner_case_kind = 'application', owner_case_id = application_id WHERE application_id IS NOT NULL;
