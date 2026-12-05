ALTER TABLE "applications" ADD COLUMN "lifecycle_key" text;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "lifecycle_version" integer;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_lifecycle_pin_check" CHECK (("applications"."lifecycle_key" is null) = ("applications"."lifecycle_version" is null));