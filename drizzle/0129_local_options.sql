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
WHERE "kind" = 'building_program';--> statement-breakpoint
UPDATE "applications"
SET "applicability" = jsonb_build_object(
	'building_permits', true,
	'building_code_choice', "applicability"->'codeChoice'
)
WHERE "applicability" IS NOT NULL AND "applicability" ? 'codeChoice';
