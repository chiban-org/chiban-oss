DROP TABLE "enforcement_civil_actions" CASCADE;--> statement-breakpoint
DROP TABLE "hold_permit_actions" CASCADE;--> statement-breakpoint
ALTER TABLE "clocks" DROP CONSTRAINT "clocks_application_owner_check";--> statement-breakpoint
ALTER TABLE "enforcement_cases" DROP CONSTRAINT "enforcement_cases_public_summary_check";--> statement-breakpoint
ALTER TABLE "clocks" DROP CONSTRAINT "clocks_application_id_applications_id_fk";
--> statement-breakpoint
DROP INDEX "clocks_application_idx";--> statement-breakpoint
DROP INDEX "enforcement_cases_status_idx";--> statement-breakpoint
DROP INDEX "rtk_requests_status_due_idx";--> statement-breakpoint
DROP INDEX "rtk_requests_due_idx";--> statement-breakpoint
ALTER TABLE "citations" DROP COLUMN "status";--> statement-breakpoint
ALTER TABLE "citations" DROP COLUMN "response_due";--> statement-breakpoint
ALTER TABLE "clocks" DROP COLUMN "application_id";--> statement-breakpoint
ALTER TABLE "enforcement_cases" DROP COLUMN "status";--> statement-breakpoint
ALTER TABLE "enforcement_cases" DROP COLUMN "is_public";--> statement-breakpoint
ALTER TABLE "enforcement_orders" DROP COLUMN "status";--> statement-breakpoint
ALTER TABLE "inspections" DROP COLUMN "status";--> statement-breakpoint
ALTER TABLE "rtk_requests" DROP COLUMN "status";--> statement-breakpoint
ALTER TABLE "rtk_requests" DROP COLUMN "response_due";--> statement-breakpoint
ALTER TABLE "rtk_requests" DROP COLUMN "stated_due";--> statement-breakpoint
ALTER TABLE "rtk_requests" DROP COLUMN "open_due_on";