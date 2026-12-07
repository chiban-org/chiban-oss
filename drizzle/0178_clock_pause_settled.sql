ALTER TABLE "clock_pauses" ADD COLUMN "settled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE clock_pauses p SET settled = true WHERE p.resumed_on IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clock_pauses o WHERE o.clock_id = p.clock_id AND o.resumed_on IS NULL AND o.paused_on < p.resumed_on);
