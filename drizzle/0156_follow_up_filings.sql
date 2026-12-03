CREATE TABLE "follow_up_filings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"clock_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"filed_on" date NOT NULL,
	"reference" text NOT NULL,
	"document_id" uuid NOT NULL,
	"releases_filing_id" uuid,
	"release_filed_on" date,
	"release_reference" text,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "follow_up_filings_release_shape" CHECK (("follow_up_filings"."releases_filing_id" is null) = ("follow_up_filings"."release_filed_on" is null) and ("follow_up_filings"."release_filed_on" is null) = ("follow_up_filings"."release_reference" is null)),
	CONSTRAINT "follow_up_filings_release_kind" CHECK ("follow_up_filings"."kind" = 'restriction_certificate' or "follow_up_filings"."releases_filing_id" is null)
);
--> statement-breakpoint
ALTER TABLE "follow_up_filings" ADD CONSTRAINT "follow_up_filings_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_filings" ADD CONSTRAINT "follow_up_filings_clock_id_clocks_id_fk" FOREIGN KEY ("clock_id") REFERENCES "public"."clocks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "follow_up_filings_clock_idx" ON "follow_up_filings" USING btree ("clock_id");--> statement-breakpoint
CREATE INDEX "follow_up_filings_application_idx" ON "follow_up_filings" USING btree ("application_id");