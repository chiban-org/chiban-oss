ALTER TABLE "rtk_requests" ADD COLUMN "residency_category" text;--> statement-breakpoint
ALTER TABLE "rtk_requests" ADD COLUMN "denial_reason" text;--> statement-breakpoint
ALTER TABLE "rtk_time_statements" ADD COLUMN "inspection_place" text;--> statement-breakpoint
ALTER TABLE "rtk_time_statements" ADD COLUMN "inspection_time" text;--> statement-breakpoint
ALTER TABLE "town_settings" ADD COLUMN "require_residency_statement" boolean DEFAULT false NOT NULL;