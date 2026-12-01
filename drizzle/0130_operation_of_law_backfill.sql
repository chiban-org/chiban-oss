INSERT INTO "operation_of_law_outcomes" ("application_id", "rule_key", "rule_version", "trigger", "result", "due_on", "fired_on", "created_at")
SELECT "application_id", "rule_key", "rule_version", 'automatic', 'refused', "due_on", "fired_on", "created_at"
FROM "deemed_refusals"
ON CONFLICT ("application_id") DO NOTHING;--> statement-breakpoint
INSERT INTO "operation_of_law_outcomes" ("application_id", "rule_key", "rule_version", "trigger", "result", "due_on", "fired_on", "created_at")
SELECT DISTINCT ON (sc."application_id") sc."application_id", c."rule_key", c."rule_version", 'on_request', 'approved', c."current_due", sc."decided_on", sc."recorded_at"
FROM "selectmen_certifications" sc
JOIN "clocks" c ON c."application_id" = sc."application_id" AND c."rule_key" = 'nh.pb.decision' AND c."current_due" < sc."requested_on"
WHERE sc."outcome" = 'certified' AND sc."decided_on" IS NOT NULL
ORDER BY sc."application_id", c."created_at" DESC
ON CONFLICT ("application_id") DO NOTHING;
