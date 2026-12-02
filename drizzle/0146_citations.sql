CREATE TABLE "citations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"finding_id" uuid NOT NULL,
	"fine_entry_id" uuid NOT NULL,
	"number" text NOT NULL,
	"rule_key" text NOT NULL,
	"rule_version" integer NOT NULL,
	"status" text DEFAULT 'issued' NOT NULL,
	"issued_on" date NOT NULL,
	"issued_at_minute" integer NOT NULL,
	"violator_name" text NOT NULL,
	"violator_address" text NOT NULL,
	"offense_on" date NOT NULL,
	"offense_at_minute" integer NOT NULL,
	"facts" text NOT NULL,
	"ordinance_section" text NOT NULL,
	"fine_label" text NOT NULL,
	"fine_cents" integer,
	"uncontested_fine_cents" integer,
	"contested_max_cents" integer,
	"officer_id" uuid NOT NULL,
	"officer_name" text NOT NULL,
	"service_method" text NOT NULL,
	"violator_absent" boolean DEFAULT false NOT NULL,
	"posting_attempts" text,
	"delivered_to_official_name" text NOT NULL,
	"delivered_to_official_on" date NOT NULL,
	"response_due" jsonb NOT NULL,
	"response_kind" text,
	"response_received_on" date,
	"withdrawn_reason" text,
	"document_id" uuid,
	"row_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citations_number_unique" UNIQUE("number"),
	CONSTRAINT "citations_minutes" CHECK ("citations"."issued_at_minute" between 0 and 1439 and "citations"."offense_at_minute" between 0 and 1439),
	CONSTRAINT "citations_absent_for_adult" CHECK ("citations"."service_method" <> 'adult_on_premises' or "citations"."violator_absent"),
	CONSTRAINT "citations_attempts_for_posting" CHECK ("citations"."service_method" <> 'posting' or "citations"."posting_attempts" is not null)
);
--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_case_id_enforcement_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."enforcement_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_finding_id_violation_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."violation_findings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_fine_entry_id_citation_fine_schedule_id_fk" FOREIGN KEY ("fine_entry_id") REFERENCES "public"."citation_fine_schedule"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "citations_case_idx" ON "citations" USING btree ("case_id");