ALTER TABLE "boards" ADD COLUMN "board_function" text;--> statement-breakpoint
UPDATE "boards" SET "board_function" = CASE "kind"
	WHEN 'planning_board' THEN 'planning'
	WHEN 'zba' THEN 'appeals'
	ELSE 'advisory'
END;--> statement-breakpoint
ALTER TABLE "boards" ALTER COLUMN "board_function" SET NOT NULL;--> statement-breakpoint
DROP INDEX "boards_one_active_unique_kind_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "boards_one_active_per_function_idx" ON "boards" USING btree ("board_function") WHERE "boards"."archived_at" is null and "boards"."board_function" in ('planning', 'appeals');
