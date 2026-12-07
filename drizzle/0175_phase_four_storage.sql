CREATE TABLE "parcel_areas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parcel_id" uuid NOT NULL,
	"area_kind" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"set_by_transition_id" uuid,
	"recorded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"lifecycle_key" text NOT NULL,
	"lifecycle_version" integer NOT NULL,
	"state" text NOT NULL,
	"state_category" text NOT NULL,
	"row_version" integer DEFAULT 0 NOT NULL,
	"created_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_cases_project_id_unique" UNIQUE("project_id")
);
--> statement-breakpoint
CREATE TABLE "slot_bindings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slot_key" text NOT NULL,
	"area_key" text,
	"case_kind" text,
	"case_id" uuid,
	"source" text NOT NULL,
	"board_id" uuid,
	"party" jsonb,
	"legal_effect" text,
	"bylaw" jsonb,
	"bound_on" date NOT NULL,
	"ended_on" date,
	"bound_by_transition_id" uuid,
	"recorded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "town_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"subject" text NOT NULL,
	"applicant_name" text,
	"filed_on" date NOT NULL,
	"lifecycle_key" text NOT NULL,
	"lifecycle_version" integer NOT NULL,
	"state" text NOT NULL,
	"state_category" text NOT NULL,
	"row_version" integer DEFAULT 0 NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "town_cases_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "vesting_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"vesting_kind" text NOT NULL,
	"fixed_on" date NOT NULL,
	"fixed_by_event_id" uuid,
	"source_link_id" uuid,
	"parcel_id" uuid,
	"term_ends_on" date,
	"ended_on" date,
	"ended_by_event_id" uuid,
	"ended_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "appeals" ALTER COLUMN "kind" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "appeals" ALTER COLUMN "appellant_name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "appeals" ALTER COLUMN "recorded_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "hearings" ALTER COLUMN "application_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "appeal_nodes" ADD COLUMN "appeal_id" uuid;--> statement-breakpoint
ALTER TABLE "appeals" ADD COLUMN "lifecycle_key" text;--> statement-breakpoint
ALTER TABLE "appeals" ADD COLUMN "lifecycle_version" integer;--> statement-breakpoint
ALTER TABLE "appeals" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "appeals" ADD COLUMN "state_category" text;--> statement-breakpoint
ALTER TABLE "appeals" ADD COLUMN "route_key" text;--> statement-breakpoint
ALTER TABLE "appeals" ADD COLUMN "row_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "case_holds" ADD COLUMN "release_source" text;--> statement-breakpoint
ALTER TABLE "config_versions" ADD COLUMN "effective_on" date;--> statement-breakpoint
ALTER TABLE "hearings" ADD COLUMN "case_kind" text;--> statement-breakpoint
ALTER TABLE "hearings" ADD COLUMN "case_id" uuid;--> statement-breakpoint
ALTER TABLE "case_events" ADD COLUMN "delivered_from" uuid;--> statement-breakpoint
ALTER TABLE "notice_sets" ADD COLUMN "owner_case_kind" text;--> statement-breakpoint
ALTER TABLE "notice_sets" ADD COLUMN "owner_case_id" uuid;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "area_key" text;--> statement-breakpoint
ALTER TABLE "parcel_areas" ADD CONSTRAINT "parcel_areas_parcel_id_parcels_id_fk" FOREIGN KEY ("parcel_id") REFERENCES "public"."parcels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_cases" ADD CONSTRAINT "project_cases_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slot_bindings" ADD CONSTRAINT "slot_bindings_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slot_bindings" ADD CONSTRAINT "slot_bindings_bound_by_transition_id_case_transitions_id_fk" FOREIGN KEY ("bound_by_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vesting_records" ADD CONSTRAINT "vesting_records_fixed_by_event_id_case_events_id_fk" FOREIGN KEY ("fixed_by_event_id") REFERENCES "public"."case_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vesting_records" ADD CONSTRAINT "vesting_records_source_link_id_case_links_id_fk" FOREIGN KEY ("source_link_id") REFERENCES "public"."case_links"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vesting_records" ADD CONSTRAINT "vesting_records_parcel_id_parcels_id_fk" FOREIGN KEY ("parcel_id") REFERENCES "public"."parcels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "parcel_areas_one_open_idx" ON "parcel_areas" USING btree ("parcel_id") WHERE "parcel_areas"."valid_to" is null;--> statement-breakpoint
CREATE INDEX "slot_bindings_case_slot_idx" ON "slot_bindings" USING btree ("case_kind","case_id","slot_key");--> statement-breakpoint
CREATE INDEX "vesting_records_case_idx" ON "vesting_records" USING btree ("case_kind","case_id");--> statement-breakpoint
CREATE INDEX "vesting_records_open_parcel_idx" ON "vesting_records" USING btree ("parcel_id") WHERE "vesting_records"."ended_on" is null;--> statement-breakpoint
ALTER TABLE "appeal_nodes" ADD CONSTRAINT "appeal_nodes_appeal_id_appeals_id_fk" FOREIGN KEY ("appeal_id") REFERENCES "public"."appeals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_events" ADD CONSTRAINT "case_events_delivered_from_case_events_id_fk" FOREIGN KEY ("delivered_from") REFERENCES "public"."case_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "case_events_delivered_once_idx" ON "case_events" USING btree ("case_kind","case_id","delivered_from");