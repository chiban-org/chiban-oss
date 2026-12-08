CREATE TABLE "requester_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_key" text NOT NULL,
	"max_open" integer NOT NULL,
	"ordered_on" date NOT NULL,
	"expires_on" date,
	"court" text NOT NULL,
	"docket" text NOT NULL,
	"document_id" uuid,
	"recorded_by" uuid
);
--> statement-breakpoint
ALTER TABLE "parcel_areas" ADD COLUMN "split_areas" jsonb;--> statement-breakpoint
CREATE INDEX "requester_limits_key_idx" ON "requester_limits" USING btree ("requester_key");