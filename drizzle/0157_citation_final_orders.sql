CREATE TABLE "citation_final_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"citation_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"entered_on" date NOT NULL,
	"findings" text,
	"fine_cents" integer,
	"remedy_text" text,
	"remedy_due_on" date,
	"fine_if_not_remedied_cents" integer,
	"remedy_result" text,
	"remedy_result_on" date,
	"appeal_waived" boolean NOT NULL,
	"appeal_due" jsonb,
	"appeal_filed_on" date,
	"notice_sent_on" date,
	"notice_method" text,
	"document_id" uuid,
	"superseded_at" timestamp with time zone,
	"superseded_reason" text,
	"entered_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citation_final_orders_waiver" CHECK ("citation_final_orders"."appeal_waived" = ("citation_final_orders"."kind" in ('default_no_response', 'default_no_appearance')) and "citation_final_orders"."appeal_waived" = ("citation_final_orders"."appeal_due" is null)),
	CONSTRAINT "citation_final_orders_findings" CHECK ("citation_final_orders"."kind" not in ('hearing_upheld', 'hearing_dismissed') or "citation_final_orders"."findings" is not null)
);
--> statement-breakpoint
ALTER TABLE "citation_final_orders" ADD CONSTRAINT "citation_final_orders_citation_id_citations_id_fk" FOREIGN KEY ("citation_id") REFERENCES "public"."citations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation_final_orders" ADD CONSTRAINT "citation_final_orders_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "citation_final_orders_live_idx" ON "citation_final_orders" USING btree ("citation_id") WHERE "citation_final_orders"."superseded_at" is null;