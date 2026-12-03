CREATE TABLE "permit_review_hearings" (
	"review_id" uuid PRIMARY KEY NOT NULL,
	"meeting_id" uuid NOT NULL,
	"notice_sent_on" date,
	"notice_document_id" uuid,
	"board_decided_on" date,
	"report_true" boolean,
	"no_steps_taken" boolean,
	"authorizes_revocation" boolean,
	"findings" text,
	"official_acted_on" date,
	"official_action" text,
	"scheduled_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "permit_review_hearings_authorization" CHECK ("permit_review_hearings"."authorizes_revocation" is not true or ("permit_review_hearings"."report_true" is true and "permit_review_hearings"."no_steps_taken" is true)),
	CONSTRAINT "permit_review_hearings_official" CHECK ("permit_review_hearings"."official_action" is null or "permit_review_hearings"."authorizes_revocation" is true)
);
--> statement-breakpoint
ALTER TABLE "permit_review_hearings" ADD CONSTRAINT "permit_review_hearings_review_id_permit_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."permit_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "permit_review_hearings" ADD CONSTRAINT "permit_review_hearings_meeting_id_board_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."board_meetings"("id") ON DELETE no action ON UPDATE no action;