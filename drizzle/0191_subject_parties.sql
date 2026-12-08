CREATE TABLE "case_subject_parties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"party_id" uuid NOT NULL,
	"role" text NOT NULL,
	"linked_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "registered_parties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"party_kind" text NOT NULL,
	"name" text NOT NULL,
	"credential" text,
	"credential_expires_on" date,
	"status" text DEFAULT 'active' NOT NULL,
	"registered_on" date NOT NULL,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "case_subject_parties" ADD CONSTRAINT "case_subject_parties_party_id_registered_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."registered_parties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "case_subject_parties_once_idx" ON "case_subject_parties" USING btree ("case_kind","case_id","party_id","role");--> statement-breakpoint
CREATE INDEX "case_subject_parties_party_idx" ON "case_subject_parties" USING btree ("party_id","role");--> statement-breakpoint
CREATE INDEX "registered_parties_kind_idx" ON "registered_parties" USING btree ("party_kind");