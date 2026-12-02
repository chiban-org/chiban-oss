CREATE TABLE "legislative_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"recommendation_id" uuid NOT NULL,
	"voted_on" date NOT NULL,
	"result" text NOT NULL,
	"path" text NOT NULL,
	"legislative_hearing_id" uuid,
	"conditions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"findings" text,
	"plan_finding" text,
	"votes_yes" integer NOT NULL,
	"votes_no" integer NOT NULL,
	"body_size" integer NOT NULL,
	"override" boolean NOT NULL,
	"tie_adoption" boolean NOT NULL,
	"late" boolean DEFAULT false NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "legislative_actions" ADD CONSTRAINT "legislative_actions_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legislative_actions" ADD CONSTRAINT "legislative_actions_recommendation_id_map_amendment_recommendations_id_fk" FOREIGN KEY ("recommendation_id") REFERENCES "public"."map_amendment_recommendations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legislative_actions" ADD CONSTRAINT "legislative_actions_legislative_hearing_id_legislative_hearings_id_fk" FOREIGN KEY ("legislative_hearing_id") REFERENCES "public"."legislative_hearings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "legislative_actions_application_idx" ON "legislative_actions" USING btree ("application_id");