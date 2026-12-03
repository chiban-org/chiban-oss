CREATE TABLE "follow_up_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"releases_filing_id" uuid NOT NULL,
	"released_on" date NOT NULL,
	"reference" text NOT NULL,
	"document_id" uuid NOT NULL,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "follow_up_releases" ADD CONSTRAINT "follow_up_releases_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_releases" ADD CONSTRAINT "follow_up_releases_releases_filing_id_follow_up_filings_id_fk" FOREIGN KEY ("releases_filing_id") REFERENCES "public"."follow_up_filings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "follow_up_releases_filing_idx" ON "follow_up_releases" USING btree ("releases_filing_id");--> statement-breakpoint
CREATE INDEX "follow_up_releases_application_idx" ON "follow_up_releases" USING btree ("application_id");