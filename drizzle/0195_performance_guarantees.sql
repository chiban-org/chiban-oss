CREATE TABLE "performance_guarantees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"held_cents" integer NOT NULL,
	"posted_on" date NOT NULL,
	"expires_on" date,
	"released_on" date,
	"posted_by_transition_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "performance_guarantees_amounts_check" CHECK ("performance_guarantees"."amount_cents" > 0 and "performance_guarantees"."held_cents" between 0 and "performance_guarantees"."amount_cents"),
	CONSTRAINT "performance_guarantees_released_check" CHECK (("performance_guarantees"."released_on" is null) = ("performance_guarantees"."held_cents" > 0))
);
--> statement-breakpoint
ALTER TABLE "performance_guarantees" ADD CONSTRAINT "performance_guarantees_posted_by_transition_id_case_transitions_id_fk" FOREIGN KEY ("posted_by_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "performance_guarantees_case_idx" ON "performance_guarantees" USING btree ("case_kind","case_id");