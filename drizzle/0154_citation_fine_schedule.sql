CREATE TABLE "citation_fine_schedule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offer_key" text NOT NULL,
	"ordinance_section" text NOT NULL,
	"label" text NOT NULL,
	"fine_cents" integer,
	"uncontested_fine_cents" integer,
	"contested_max_cents" integer,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"civil_offense_confirmed_by" uuid NOT NULL,
	"civil_offense_confirmed_at" timestamp with time zone NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citation_fine_schedule_one_model" CHECK (("citation_fine_schedule"."fine_cents" > 0 and "citation_fine_schedule"."uncontested_fine_cents" is null and "citation_fine_schedule"."contested_max_cents" is null) or ("citation_fine_schedule"."fine_cents" is null and "citation_fine_schedule"."uncontested_fine_cents" > 0 and "citation_fine_schedule"."contested_max_cents" > "citation_fine_schedule"."uncontested_fine_cents")),
	CONSTRAINT "citation_fine_schedule_dates" CHECK ("citation_fine_schedule"."effective_to" is null or "citation_fine_schedule"."effective_to" > "citation_fine_schedule"."effective_from")
);
--> statement-breakpoint
CREATE INDEX "citation_fine_schedule_offer_idx" ON "citation_fine_schedule" USING btree ("offer_key");