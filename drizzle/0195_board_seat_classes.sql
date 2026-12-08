ALTER TABLE "board_memberships" ADD COLUMN "seat_class" text;--> statement-breakpoint
ALTER TABLE "board_memberships" ADD COLUMN "extraterritorial" boolean DEFAULT false NOT NULL;