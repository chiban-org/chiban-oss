CREATE TABLE "legislative_hearings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"hearing_on" date NOT NULL,
	"status" text NOT NULL,
	"moved_to" uuid,
	"notice_set_id" uuid NOT NULL,
	"held_on" date,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "legislative_transmittals" (
	"application_id" uuid PRIMARY KEY NOT NULL,
	"transmitted_on" date NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "legislative_hearings" ADD CONSTRAINT "legislative_hearings_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legislative_hearings" ADD CONSTRAINT "legislative_hearings_notice_set_id_notice_sets_id_fk" FOREIGN KEY ("notice_set_id") REFERENCES "public"."notice_sets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legislative_transmittals" ADD CONSTRAINT "legislative_transmittals_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "legislative_hearings_application_idx" ON "legislative_hearings" USING btree ("application_id");