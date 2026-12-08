ALTER TABLE "enforcement_fines" DROP CONSTRAINT "enforcement_fines_amount_positive";--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD COLUMN "per_day_cents" integer;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD COLUMN "accrues_from" date;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD COLUMN "accrues_until" date;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD COLUMN "cap_cents" integer;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD COLUMN "reduced_to_cents" integer;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD COLUMN "reduced_by_transition_id" uuid;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD CONSTRAINT "enforcement_fines_reduced_by_transition_id_case_transitions_id_fk" FOREIGN KEY ("reduced_by_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD CONSTRAINT "enforcement_fines_reduced_not_negative" CHECK ("enforcement_fines"."reduced_to_cents" >= 0);--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD CONSTRAINT "enforcement_fines_cap_positive" CHECK ("enforcement_fines"."cap_cents" > 0);--> statement-breakpoint
ALTER TABLE "enforcement_fines" ADD CONSTRAINT "enforcement_fines_amount_positive" CHECK ("enforcement_fines"."amount_cents" > 0 or ("enforcement_fines"."amount_cents" >= 0 and "enforcement_fines"."per_day_cents" > 0 and "enforcement_fines"."accrues_from" is not null));