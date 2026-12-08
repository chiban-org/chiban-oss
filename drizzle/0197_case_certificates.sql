CREATE TABLE "case_certificates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"certificate_kind" text NOT NULL,
	"number" text NOT NULL,
	"issued_on" date NOT NULL,
	"issued_by_transition_id" uuid NOT NULL,
	"document_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "case_certificates" ADD CONSTRAINT "case_certificates_issued_by_transition_id_case_transitions_id_fk" FOREIGN KEY ("issued_by_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_certificates" ADD CONSTRAINT "case_certificates_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "case_certificates_one_per_kind_uq" ON "case_certificates" USING btree ("case_kind","case_id","certificate_kind");--> statement-breakpoint
CREATE UNIQUE INDEX "case_certificates_number_uq" ON "case_certificates" USING btree ("number");