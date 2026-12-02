UPDATE "appeal_nodes" SET "kind" = CASE "kind"
	WHEN 'zba_decision' THEN 'appeals_decision'
	WHEN 'pb_decision' THEN 'planning_decision'
	WHEN 'zba_appeal' THEN 'board_appeal'
END
WHERE "kind" IN ('zba_decision', 'pb_decision', 'zba_appeal');
--> statement-breakpoint
UPDATE "enforcement_appeals" SET "board" = 'appeals' WHERE "board" = 'zba';--> statement-breakpoint
UPDATE "restraining_orders" SET "issued_by" = 'appeals' WHERE "issued_by" = 'zba';
