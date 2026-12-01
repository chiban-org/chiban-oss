UPDATE "applications" a
SET "applicability" = jsonb_build_object(
	'building_permits', COALESCE((
		SELECT cv."body"->'permitsEnabled'
		FROM "application_snapshots" s
		JOIN "config_versions" cv ON cv."kind" = 'building_program' AND cv."key" = 'default'
			AND cv."published_at" IS NOT NULL AND cv."published_at" <= s."created_at"
		WHERE s."application_id" = a."id" AND s."reason" = 'submission'
		ORDER BY s."sequence" ASC, cv."published_at" DESC
		LIMIT 1
	), 'true'::jsonb),
	'building_code_choice', a."applicability"->'codeChoice'
)
WHERE a."applicability" IS NOT NULL AND a."applicability" ? 'codeChoice';--> statement-breakpoint
UPDATE "config_versions"
SET "kind" = 'local_options',
	"body" = jsonb_build_object(
		'key', 'default',
		'values', jsonb_build_object(
			'building_permits', COALESCE("body"->'permitsEnabled', 'true'::jsonb),
			'building_code_choice', COALESCE("body"->'codeChoice', 'null'::jsonb)
		),
		'facts', CASE
			WHEN jsonb_typeof("body"->'residents') = 'number'
				THEN jsonb_build_object('residents', "body"->'residents')
			ELSE '{}'::jsonb
		END
	)
WHERE "kind" = 'building_program';
