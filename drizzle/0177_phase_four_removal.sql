DROP TABLE "reliance_links" CASCADE;--> statement-breakpoint
ALTER TABLE "appeals" DROP COLUMN "kind";--> statement-breakpoint
ALTER TABLE "appeals" DROP COLUMN "resolved_on";--> statement-breakpoint
ALTER TABLE "appeals" DROP COLUMN "outcome";--> statement-breakpoint
ALTER TABLE "appeals" DROP COLUMN "resolved_by";--> statement-breakpoint
ALTER TABLE "projects" DROP COLUMN "final_approval_on";--> statement-breakpoint
ALTER TABLE "projects" DROP COLUMN "final_review_board";