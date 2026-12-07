DROP INDEX "notification_outbox_dedup_idx";--> statement-breakpoint
DROP INDEX "notification_outbox_party_dedup_idx";--> statement-breakpoint
ALTER TABLE "notification_outbox" ALTER COLUMN "application_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD COLUMN "case_kind" text;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD COLUMN "case_id" uuid;--> statement-breakpoint
UPDATE "notification_outbox" SET "case_kind" = 'application', "case_id" = "application_id";--> statement-breakpoint
ALTER TABLE "notification_outbox" ALTER COLUMN "case_kind" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_outbox" ALTER COLUMN "case_id" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_outbox_dedup_idx" ON "notification_outbox" USING btree ("event","case_kind","case_id","recipient_user_id",coalesce("payload"->>'discriminator', ''));--> statement-breakpoint
CREATE UNIQUE INDEX "notification_outbox_party_dedup_idx" ON "notification_outbox" USING btree ("event","case_kind","case_id","recipient_party_id",coalesce("payload"->>'discriminator', '')) WHERE "notification_outbox"."recipient_party_id" is not null;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_application_owner_check" CHECK ("notification_outbox"."case_kind" <> 'application' or ("notification_outbox"."application_id" is not null and "notification_outbox"."application_id" = "notification_outbox"."case_id"));