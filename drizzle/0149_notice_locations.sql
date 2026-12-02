CREATE TABLE "notice_locations" (
	"application_id" uuid PRIMARY KEY NOT NULL,
	"geographic_description" text,
	"cross_streets" text NOT NULL,
	"at_intersection" boolean DEFAULT false NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notice_locations" ADD CONSTRAINT "notice_locations_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;