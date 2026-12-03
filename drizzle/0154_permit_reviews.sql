CREATE TABLE "permit_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"clock_id" uuid NOT NULL,
	"result" text NOT NULL,
	"reviewed_on" date NOT NULL,
	"noncompliance" text,
	"report_document_id" uuid,
	"reported_on" date,
	"landowner_copied_on" date,
	"requested_on" date,
	"satisfaction_facts" text,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "permit_reviews_report_shape" CHECK (("permit_reviews"."result" = 'not_compliant') = ("permit_reviews"."reported_on" is not null and "permit_reviews"."landowner_copied_on" is not null and "permit_reviews"."landowner_copied_on" = "permit_reviews"."reported_on" and "permit_reviews"."report_document_id" is not null and "permit_reviews"."noncompliance" is not null)),
	CONSTRAINT "permit_reviews_satisfied_shape" CHECK (("permit_reviews"."result" = 'permanently_satisfied') = ("permit_reviews"."requested_on" is not null and "permit_reviews"."satisfaction_facts" is not null))
);
--> statement-breakpoint
ALTER TABLE "permit_reviews" ADD CONSTRAINT "permit_reviews_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "permit_reviews" ADD CONSTRAINT "permit_reviews_clock_id_clocks_id_fk" FOREIGN KEY ("clock_id") REFERENCES "public"."clocks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "permit_reviews_clock_idx" ON "permit_reviews" USING btree ("clock_id");--> statement-breakpoint
CREATE INDEX "permit_reviews_application_idx" ON "permit_reviews" USING btree ("application_id");