ALTER TABLE "clock_adjustments" ADD COLUMN "extension_kind" text;--> statement-breakpoint
ALTER TABLE "clock_adjustments" ADD COLUMN "switches_off_consequence" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clock_adjustments" ADD COLUMN "consent_document_ids" jsonb;--> statement-breakpoint
ALTER TABLE "clock_adjustments" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "clocks" ADD COLUMN "instance_key" text;--> statement-breakpoint
ALTER TABLE "clocks" ADD COLUMN "start_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "clocks" ADD COLUMN "due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "clocks" ADD CONSTRAINT "clocks_instants_check" CHECK (("clocks"."start_at" is null) = ("clocks"."due_at" is null));