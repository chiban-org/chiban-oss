UPDATE "appeal_nodes" SET "kind" = CASE "kind"
	WHEN 'zba_decision' THEN 'appeals_decision'
	WHEN 'pb_decision' THEN 'planning_decision'
	WHEN 'zba_appeal' THEN 'board_appeal'
END
WHERE "kind" IN ('zba_decision', 'pb_decision', 'zba_appeal');
--> statement-breakpoint
UPDATE "enforcement_appeals" SET "board" = 'appeals' WHERE "board" = 'zba';--> statement-breakpoint
UPDATE "restraining_orders" SET "issued_by" = 'appeals' WHERE "issued_by" = 'zba';--> statement-breakpoint
UPDATE "decision_deliveries" SET "recipient_role" = CASE "recipient_role"
	WHEN 'planning_board' THEN 'planning_body'
	WHEN 'municipal_officers' THEN 'governing_body'
END
WHERE "recipient_role" IN ('planning_board', 'municipal_officers');--> statement-breakpoint
UPDATE "notice_items"
SET "roles" = array_replace(array_replace("roles", 'planning_board', 'planning_body'), 'municipal_officers', 'governing_body')
WHERE "roles" && ARRAY['planning_board', 'municipal_officers']::text[];--> statement-breakpoint
ALTER TABLE "abutter_list_recipients" DISABLE TRIGGER abutter_list_recipients_guard;--> statement-breakpoint
UPDATE "abutter_list_recipients"
SET "data" = jsonb_set("data", '{roles}', (
	SELECT jsonb_agg(CASE r WHEN 'planning_board' THEN 'planning_body' WHEN 'municipal_officers' THEN 'governing_body' ELSE r END ORDER BY o)
	FROM jsonb_array_elements_text("data"->'roles') WITH ORDINALITY AS e(r, o)
))
WHERE "data"->'roles' ?| ARRAY['planning_board', 'municipal_officers'];--> statement-breakpoint
ALTER TABLE "abutter_list_recipients" ENABLE TRIGGER abutter_list_recipients_guard;--> statement-breakpoint
ALTER TABLE "abutter_lists" DISABLE TRIGGER abutter_lists_guard;--> statement-breakpoint
UPDATE "abutter_lists"
SET "incomplete" = jsonb_set("incomplete", '{resolver}', (
	SELECT jsonb_agg(CASE i->>'role'
		WHEN 'planning_board' THEN jsonb_set(i, '{role}', '"planning_body"')
		WHEN 'municipal_officers' THEN jsonb_set(i, '{role}', '"governing_body"')
		ELSE i END ORDER BY o)
	FROM jsonb_array_elements("incomplete"->'resolver') WITH ORDINALITY AS e(i, o)
))
WHERE jsonb_typeof("incomplete"->'resolver') = 'array'
	AND EXISTS (
		SELECT 1 FROM jsonb_array_elements("incomplete"->'resolver') AS x(i)
		WHERE i->>'role' IN ('planning_board', 'municipal_officers')
	);--> statement-breakpoint
UPDATE "abutter_lists"
SET "snapshot" = jsonb_set("snapshot", '{recipients}', (
	SELECT jsonb_agg(
		CASE WHEN rec->'roles' ?| ARRAY['planning_board', 'municipal_officers']
		THEN jsonb_set(rec, '{roles}', (
			SELECT jsonb_agg(CASE r WHEN 'planning_board' THEN 'planning_body' WHEN 'municipal_officers' THEN 'governing_body' ELSE r END ORDER BY ro)
			FROM jsonb_array_elements_text(rec->'roles') WITH ORDINALITY AS f(r, ro)
		))
		ELSE rec END ORDER BY o)
	FROM jsonb_array_elements("snapshot"->'recipients') WITH ORDINALITY AS e(rec, o)
))
WHERE "snapshot" IS NOT NULL
	AND EXISTS (
		SELECT 1 FROM jsonb_array_elements("snapshot"->'recipients') AS x(rec)
		WHERE rec->'roles' ?| ARRAY['planning_board', 'municipal_officers']
	);--> statement-breakpoint
ALTER TABLE "abutter_lists" ENABLE TRIGGER abutter_lists_guard;
