DROP INDEX "inspections_slot_idx";--> statement-breakpoint
DROP INDEX "inspections_one_open_reinspection_idx";--> statement-breakpoint
ALTER TABLE "inspections" ADD COLUMN "booking_status" text;--> statement-breakpoint
UPDATE "inspections" SET "booking_status" = CASE "status" WHEN 'requested' THEN 'pending' WHEN 'scheduled' THEN 'held' ELSE 'none' END;--> statement-breakpoint
ALTER TABLE "inspections" ALTER COLUMN "booking_status" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "inspections_slot_idx" ON "inspections" USING btree ("inspector_user_id","scheduled_date","start_minute") WHERE "inspections"."booking_status" = 'held';--> statement-breakpoint
CREATE UNIQUE INDEX "inspections_one_open_reinspection_idx" ON "inspections" USING btree ("reinspection_of") WHERE "inspections"."booking_status" in ('pending', 'held');