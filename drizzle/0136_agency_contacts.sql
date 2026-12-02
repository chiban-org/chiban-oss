UPDATE "config_versions"
SET "body" = ("body" - 'nhDes') || jsonb_build_object(
	'agencies',
	CASE
		WHEN jsonb_typeof("body"->'nhDes') = 'object' THEN jsonb_build_object('nh_des', "body"->'nhDes')
		ELSE '{}'::jsonb
	END
)
WHERE "kind" = 'regional_contacts';
