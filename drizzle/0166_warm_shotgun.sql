CREATE TABLE "case_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigserial NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"event_key" text NOT NULL,
	"effective_on" date NOT NULL,
	"source" text NOT NULL,
	"source_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "case_events_seq_unique" UNIQUE("seq")
);
--> statement-breakpoint
CREATE TABLE "case_transitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigserial NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"lifecycle_key" text NOT NULL,
	"lifecycle_version" integer NOT NULL,
	"transition_key" text NOT NULL,
	"from_state" text NOT NULL,
	"to_state" text,
	"outcome" text,
	"step_type" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"decided_by" jsonb NOT NULL,
	"recorded_by" uuid,
	"effective_on" date NOT NULL,
	"fired_on" date,
	"recorded_at" timestamp with time zone NOT NULL,
	"setting_versions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"superseded_by" uuid,
	"superseded_at" timestamp with time zone,
	CONSTRAINT "case_transitions_seq_unique" UNIQUE("seq")
);
--> statement-breakpoint
CREATE INDEX "case_events_case_idx" ON "case_events" USING btree ("case_kind","case_id");--> statement-breakpoint
CREATE INDEX "case_events_key_idx" ON "case_events" USING btree ("event_key");--> statement-breakpoint
CREATE INDEX "case_transitions_case_idx" ON "case_transitions" USING btree ("case_kind","case_id");