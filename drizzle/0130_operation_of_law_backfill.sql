INSERT INTO "operation_of_law_outcomes" ("application_id", "rule_key", "rule_version", "trigger", "result", "due_on", "fired_on", "created_at")
SELECT "application_id", "rule_key", "rule_version", 'automatic', 'refused', "due_on", "fired_on", "created_at"
FROM "deemed_refusals"
ON CONFLICT ("application_id") DO NOTHING;--> statement-breakpoint
INSERT INTO "operation_of_law_outcomes" ("application_id", "rule_key", "rule_version", "trigger", "result", "due_on", "fired_on", "created_at")
SELECT DISTINCT ON (sc."application_id") sc."application_id", c."rule_key", c."rule_version", 'on_request', 'approved',
	COALESCE((
		SELECT (a."before"->>'currentDue')::date
		FROM "audit_log" a
		WHERE a."entity_type" = 'application'
			AND a."entity_id" = sc."application_id"::text
			AND a."action" LIKE 'clock.%'
			AND a."after"->>'clockId' = c."id"::text
			AND a."at" > sc."recorded_at"
		ORDER BY a."at" ASC
		LIMIT 1
	), c."current_due"),
	sc."decided_on", sc."recorded_at"
FROM "selectmen_certifications" sc
JOIN "clocks" c ON c."application_id" = sc."application_id" AND c."rule_key" = 'nh.pb.decision' AND (c."status" = 'met' OR (c."status" = 'stopped' AND c."met_on" IS NOT NULL))
WHERE sc."outcome" = 'certified' AND sc."decided_on" IS NOT NULL
ORDER BY sc."application_id", c."created_at" DESC
ON CONFLICT ("application_id") DO NOTHING;
