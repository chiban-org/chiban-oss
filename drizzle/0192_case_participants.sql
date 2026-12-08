CREATE TABLE "case_participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"mode" text NOT NULL,
	"source" text NOT NULL,
	"source_transition_id" uuid,
	"participated_on" date NOT NULL
);
--> statement-breakpoint
ALTER TABLE "case_participants" ADD CONSTRAINT "case_participants_source_transition_id_case_transitions_id_fk" FOREIGN KEY ("source_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "case_participants_case_idx" ON "case_participants" USING btree ("case_kind","case_id");