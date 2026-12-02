ALTER TABLE "rtk_requests" ADD COLUMN "residency_category" text;--> statement-breakpoint
ALTER TABLE "town_settings" ADD COLUMN "require_residency_statement" boolean DEFAULT false NOT NULL;