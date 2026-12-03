CREATE TABLE "citation_hearings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"citation_id" uuid NOT NULL,
	"meeting_id" uuid NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"notice_due" jsonb NOT NULL,
	"notice_sent_on" date,
	"notice_method" text,
	"appeared" boolean,
	"scheduled_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "citation_final_orders" ADD COLUMN "hearing_id" uuid;--> statement-breakpoint
ALTER TABLE "citation_hearings" ADD CONSTRAINT "citation_hearings_citation_id_citations_id_fk" FOREIGN KEY ("citation_id") REFERENCES "public"."citations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation_hearings" ADD CONSTRAINT "citation_hearings_meeting_id_board_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."board_meetings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "citation_hearings_scheduled_idx" ON "citation_hearings" USING btree ("citation_id") WHERE "citation_hearings"."status" = 'scheduled';--> statement-breakpoint
ALTER TABLE "citation_final_orders" ADD CONSTRAINT "citation_final_orders_hearing_id_citation_hearings_id_fk" FOREIGN KEY ("hearing_id") REFERENCES "public"."citation_hearings"("id") ON DELETE no action ON UPDATE no action;