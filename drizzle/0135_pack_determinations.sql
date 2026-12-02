CREATE TABLE "determination_answers" (
	"application_id" uuid NOT NULL,
	"determination_key" text NOT NULL,
	"answer" text NOT NULL,
	"reference" text,
	"suggested" jsonb,
	"reason" text,
	"supplier_key" text,
	"determined_on" date NOT NULL,
	"determined_by" uuid NOT NULL,
	CONSTRAINT "determination_answers_application_id_determination_key_pk" PRIMARY KEY("application_id","determination_key")
);
--> statement-breakpoint
ALTER TABLE "determination_answers" ADD CONSTRAINT "determination_answers_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
INSERT INTO "determination_answers" ("application_id", "determination_key", "answer", "reference", "determined_on", "determined_by")
SELECT "application_id", 'nh.regional_impact', "determination", "previous_board_ref", "determined_on", "determined_by"
FROM "regional_impact_determinations";--> statement-breakpoint
INSERT INTO "determination_answers" ("application_id", "determination_key", "answer", "suggested", "reason", "determined_on", "determined_by")
SELECT "application_id", 'nh.des_proximity', "determination", "suggested", "reason", "determined_on", "determined_by"
FROM "des_proximity_determinations";--> statement-breakpoint
INSERT INTO "determination_answers" ("application_id", "determination_key", "answer", "supplier_key", "determined_on", "determined_by")
SELECT "application_id", 'me.source_water', "determination", "supplier_key", "determined_on", "determined_by"
FROM "source_water_determinations";--> statement-breakpoint
DROP TABLE "regional_impact_determinations" CASCADE;--> statement-breakpoint
DROP TABLE "des_proximity_determinations" CASCADE;--> statement-breakpoint
DROP TABLE "source_water_determinations" CASCADE;
