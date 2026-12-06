CREATE TABLE "case_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"hold_kind" text NOT NULL,
	"source_kind" text NOT NULL,
	"source_id" uuid NOT NULL,
	"placed_on" date NOT NULL,
	"released_on" date,
	"placed_by_transition_id" uuid,
	"released_by_transition_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "case_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_kind" text NOT NULL,
	"from_kind" text NOT NULL,
	"from_id" uuid NOT NULL,
	"to_kind" text NOT NULL,
	"to_id" uuid NOT NULL,
	"target_transition_id" uuid,
	"created_on" date NOT NULL,
	"ended_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clock_pauses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clock_id" uuid NOT NULL,
	"hold_id" uuid NOT NULL,
	"paused_on" date NOT NULL,
	"resumed_on" date
);
--> statement-breakpoint
ALTER TABLE "appeal_nodes" ADD COLUMN "case_transition_id" uuid;--> statement-breakpoint
ALTER TABLE "appeal_nodes" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "state_category" text;--> statement-breakpoint
UPDATE applications SET state_category = CASE state
  WHEN 'draft' THEN 'intake'
  WHEN 'submitted' THEN 'intake'
  WHEN 'under_review' THEN 'open'
  WHEN 'decided' THEN 'decided'
  WHEN 'issued' THEN 'active'
  WHEN 'suspended' THEN 'active'
  WHEN 'closed' THEN 'closed_approved'
  WHEN 'denied' THEN 'closed_denied'
  WHEN 'withdrawn' THEN 'closed_other'
  WHEN 'expired' THEN 'closed_other'
END
WHERE lifecycle_key IS NULL OR state = 'draft';--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "state_category" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "case_holds" ADD CONSTRAINT "case_holds_placed_by_transition_id_case_transitions_id_fk" FOREIGN KEY ("placed_by_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_holds" ADD CONSTRAINT "case_holds_released_by_transition_id_case_transitions_id_fk" FOREIGN KEY ("released_by_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_links" ADD CONSTRAINT "case_links_target_transition_id_case_transitions_id_fk" FOREIGN KEY ("target_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clock_pauses" ADD CONSTRAINT "clock_pauses_clock_id_clocks_id_fk" FOREIGN KEY ("clock_id") REFERENCES "public"."clocks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clock_pauses" ADD CONSTRAINT "clock_pauses_hold_id_case_holds_id_fk" FOREIGN KEY ("hold_id") REFERENCES "public"."case_holds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "case_holds_case_idx" ON "case_holds" USING btree ("case_kind","case_id");--> statement-breakpoint
CREATE INDEX "case_links_to_idx" ON "case_links" USING btree ("to_kind","to_id");--> statement-breakpoint
CREATE INDEX "case_links_from_idx" ON "case_links" USING btree ("from_kind","from_id");--> statement-breakpoint
CREATE INDEX "clock_pauses_clock_idx" ON "clock_pauses" USING btree ("clock_id");--> statement-breakpoint
ALTER TABLE "appeal_nodes" ADD CONSTRAINT "appeal_nodes_case_transition_id_case_transitions_id_fk" FOREIGN KEY ("case_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;