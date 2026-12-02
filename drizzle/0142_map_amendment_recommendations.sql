CREATE TABLE "map_amendment_recommendations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"result" text NOT NULL,
	"none_reason" text,
	"hearing_id" uuid,
	"meeting_id" uuid,
	"voted_on" date NOT NULL,
	"conditions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"findings" text,
	"plan_finding" text,
	"evidence_summary" text,
	"votes" jsonb,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clock_adjustments" ADD COLUMN "evidence_document_id" uuid;--> statement-breakpoint
ALTER TABLE "map_amendment_recommendations" ADD CONSTRAINT "map_amendment_recommendations_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "map_amendment_recommendations" ADD CONSTRAINT "map_amendment_recommendations_hearing_id_hearings_id_fk" FOREIGN KEY ("hearing_id") REFERENCES "public"."hearings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "map_amendment_recommendations" ADD CONSTRAINT "map_amendment_recommendations_meeting_id_board_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."board_meetings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "map_amendment_recommendations_application_idx" ON "map_amendment_recommendations" USING btree ("application_id");--> statement-breakpoint
ALTER TABLE "clock_adjustments" ADD CONSTRAINT "clock_adjustments_evidence_document_id_documents_id_fk" FOREIGN KEY ("evidence_document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;