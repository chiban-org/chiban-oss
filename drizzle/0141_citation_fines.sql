ALTER TABLE "enforcement_fines" DROP CONSTRAINT "enforcement_fines_one_basis";--> statement-breakpoint
ALTER TABLE "enforcement_fines" ALTER COLUMN "court" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ALTER COLUMN "docket" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ALTER COLUMN "recorded_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD COLUMN "citation_id" uuid;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD CONSTRAINT "enforcement_fines_citation_id_citations_id_fk" FOREIGN KEY ("citation_id") REFERENCES "public"."citations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD CONSTRAINT "enforcement_fines_court_named" CHECK ("enforcement_fines"."citation_id" is not null or ("enforcement_fines"."court" is not null and "enforcement_fines"."docket" is not null));--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD CONSTRAINT "enforcement_fines_recorder" CHECK ("enforcement_fines"."citation_id" is not null or "enforcement_fines"."recorded_by" is not null);--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD CONSTRAINT "enforcement_fines_one_basis" CHECK (num_nonnulls("enforcement_fines"."judgment_step_id", "enforcement_fines"."counsel_outcome_id", "enforcement_fines"."citation_id") = 1);