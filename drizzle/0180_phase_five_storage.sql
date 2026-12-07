CREATE TABLE "case_disclosures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"source" text NOT NULL,
	"disclosed" boolean NOT NULL,
	"ground" text,
	"decided_by" uuid,
	"decided_on" date NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"superseded_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "appeals" ALTER COLUMN "application_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "citation_final_orders" ADD COLUMN "case_transition_id" uuid;--> statement-breakpoint
ALTER TABLE "citation_hearings" ADD COLUMN "case_transition_id" uuid;--> statement-breakpoint
ALTER TABLE "citations" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "citations" ADD COLUMN "state_category" text;--> statement-breakpoint
ALTER TABLE "citations" ADD COLUMN "lifecycle_key" text;--> statement-breakpoint
ALTER TABLE "citations" ADD COLUMN "lifecycle_version" integer;--> statement-breakpoint
ALTER TABLE "cure_notices" ADD COLUMN "case_transition_id" uuid;--> statement-breakpoint
ALTER TABLE "enforcement_cases" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "enforcement_cases" ADD COLUMN "state_category" text;--> statement-breakpoint
ALTER TABLE "enforcement_cases" ADD COLUMN "lifecycle_key" text;--> statement-breakpoint
ALTER TABLE "enforcement_cases" ADD COLUMN "lifecycle_version" integer;--> statement-breakpoint
ALTER TABLE "enforcement_appeals" ADD COLUMN "appeal_id" uuid;--> statement-breakpoint
ALTER TABLE "order_court_steps" ADD COLUMN "case_transition_id" uuid;--> statement-breakpoint
ALTER TABLE "enforcement_orders" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "enforcement_orders" ADD COLUMN "state_category" text;--> statement-breakpoint
ALTER TABLE "enforcement_orders" ADD COLUMN "lifecycle_key" text;--> statement-breakpoint
ALTER TABLE "enforcement_orders" ADD COLUMN "lifecycle_version" integer;--> statement-breakpoint
ALTER TABLE "order_service_events" ADD COLUMN "case_transition_id" uuid;--> statement-breakpoint
ALTER TABLE "inspections" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "inspections" ADD COLUMN "state_category" text;--> statement-breakpoint
ALTER TABLE "inspections" ADD COLUMN "lifecycle_key" text;--> statement-breakpoint
ALTER TABLE "inspections" ADD COLUMN "lifecycle_version" integer;--> statement-breakpoint
ALTER TABLE "rtk_requests" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "rtk_requests" ADD COLUMN "state_category" text;--> statement-breakpoint
ALTER TABLE "rtk_requests" ADD COLUMN "lifecycle_key" text;--> statement-breakpoint
ALTER TABLE "rtk_requests" ADD COLUMN "lifecycle_version" integer;--> statement-breakpoint
ALTER TABLE "rtk_time_statements" ADD COLUMN "case_transition_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "case_disclosures_live_idx" ON "case_disclosures" USING btree ("case_kind","case_id","source") WHERE "case_disclosures"."superseded_at" is null;--> statement-breakpoint
ALTER TABLE "citation_final_orders" ADD CONSTRAINT "citation_final_orders_case_transition_id_case_transitions_id_fk" FOREIGN KEY ("case_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation_hearings" ADD CONSTRAINT "citation_hearings_case_transition_id_case_transitions_id_fk" FOREIGN KEY ("case_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cure_notices" ADD CONSTRAINT "cure_notices_case_transition_id_case_transitions_id_fk" FOREIGN KEY ("case_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enforcement_appeals" ADD CONSTRAINT "enforcement_appeals_appeal_id_appeals_id_fk" FOREIGN KEY ("appeal_id") REFERENCES "public"."appeals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_court_steps" ADD CONSTRAINT "order_court_steps_case_transition_id_case_transitions_id_fk" FOREIGN KEY ("case_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_service_events" ADD CONSTRAINT "order_service_events_case_transition_id_case_transitions_id_fk" FOREIGN KEY ("case_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rtk_time_statements" ADD CONSTRAINT "rtk_time_statements_case_transition_id_case_transitions_id_fk" FOREIGN KEY ("case_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
UPDATE "enforcement_cases" SET "state" = "status", "state_category" = CASE "status" WHEN 'intake' THEN 'intake' WHEN 'investigating' THEN 'open' WHEN 'violation_found' THEN 'open' WHEN 'no_violation' THEN 'decided' WHEN 'order_issued' THEN 'active' WHEN 'in_court' THEN 'active' WHEN 'resolved' THEN 'decided' WHEN 'closed' THEN 'closed_other' END;--> statement-breakpoint
UPDATE "enforcement_orders" SET "state" = "status", "state_category" = CASE "status" WHEN 'draft' THEN 'intake' WHEN 'issued' THEN 'active' WHEN 'served' THEN 'active' WHEN 'answered' THEN 'active' WHEN 'filed_with_court' THEN 'active' WHEN 'motion_filed' THEN 'active' WHEN 'judgment' THEN 'decided' WHEN 'annulled' THEN 'closed_other' WHEN 'withdrawn' THEN 'closed_other' WHEN 'complied' THEN 'closed_approved' END;--> statement-breakpoint
UPDATE "citations" SET "state" = "status", "state_category" = CASE "status" WHEN 'issued' THEN 'open' WHEN 'paid' THEN 'closed_approved' WHEN 'hearing_requested' THEN 'open' WHEN 'final_order' THEN 'closed_other' WHEN 'withdrawn' THEN 'closed_other' END;--> statement-breakpoint
UPDATE "inspections" SET "state" = "status", "state_category" = CASE "status" WHEN 'requested' THEN 'intake' WHEN 'scheduled' THEN 'open' WHEN 'passed' THEN 'closed_approved' WHEN 'failed' THEN 'closed_other' WHEN 'cancelled' THEN 'closed_other' END;--> statement-breakpoint
UPDATE "rtk_requests" SET "state" = "status", "state_category" = CASE "status" WHEN 'open' THEN 'open' WHEN 'responded' THEN 'decided' WHEN 'awaiting_decision' THEN 'open' WHEN 'closed' THEN 'closed_other' WHEN 'withdrawn' THEN 'closed_other' END;--> statement-breakpoint
ALTER TABLE "enforcement_cases" ALTER COLUMN "state" SET NOT NULL, ALTER COLUMN "state_category" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "enforcement_orders" ALTER COLUMN "state" SET NOT NULL, ALTER COLUMN "state_category" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "citations" ALTER COLUMN "state" SET NOT NULL, ALTER COLUMN "state_category" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "inspections" ALTER COLUMN "state" SET NOT NULL, ALTER COLUMN "state_category" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "rtk_requests" ALTER COLUMN "state" SET NOT NULL, ALTER COLUMN "state_category" SET NOT NULL;
