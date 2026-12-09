CREATE TABLE "held_complaints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"channel" text NOT NULL,
	"received_on" date NOT NULL,
	"location_text" text NOT NULL,
	"parcel_id" uuid NOT NULL,
	"area_key" text NOT NULL,
	"description" text NOT NULL,
	"complainant_name" text,
	"complainant_email" "citext",
	"complainant_phone" text,
	"photo_sha256s" text[] DEFAULT '{}' NOT NULL,
	"created_by" uuid,
	"case_id" uuid,
	"complaint_id" uuid,
	"opened_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "held_complaints_number_unique" UNIQUE("number")
);
--> statement-breakpoint
ALTER TABLE "held_complaints" ADD CONSTRAINT "held_complaints_parcel_id_parcels_id_fk" FOREIGN KEY ("parcel_id") REFERENCES "public"."parcels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "held_complaints" ADD CONSTRAINT "held_complaints_case_id_enforcement_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."enforcement_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "held_complaints" ADD CONSTRAINT "held_complaints_complaint_id_complaints_id_fk" FOREIGN KEY ("complaint_id") REFERENCES "public"."complaints"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "held_complaints_open_idx" ON "held_complaints" USING btree ("case_id");