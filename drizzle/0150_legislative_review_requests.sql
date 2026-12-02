CREATE TABLE "legislative_review_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"recommendation_id" uuid NOT NULL,
	"filed_on" date NOT NULL,
	"requested_by" text NOT NULL,
	"requester_name" text NOT NULL,
	"document_id" uuid,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "legislative_review_requests" ADD CONSTRAINT "legislative_review_requests_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legislative_review_requests" ADD CONSTRAINT "legislative_review_requests_recommendation_id_map_amendment_recommendations_id_fk" FOREIGN KEY ("recommendation_id") REFERENCES "public"."map_amendment_recommendations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legislative_review_requests" ADD CONSTRAINT "legislative_review_requests_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "legislative_review_requests_application_idx" ON "legislative_review_requests" USING btree ("application_id");