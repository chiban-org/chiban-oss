CREATE TABLE "office_closures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"closed_on" date,
	"holiday_key" text,
	"reason" text,
	"added_on" date NOT NULL,
	"added_by" uuid NOT NULL,
	"removed_on" date,
	"removed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "office_closures_shape" CHECK (("office_closures"."kind" = 'one_off' AND "office_closures"."closed_on" IS NOT NULL AND "office_closures"."holiday_key" IS NULL AND "office_closures"."reason" IS NOT NULL) OR ("office_closures"."kind" = 'observed_holiday' AND "office_closures"."holiday_key" IS NOT NULL AND "office_closures"."closed_on" IS NULL)),
	CONSTRAINT "office_closures_removed_after_added" CHECK ("office_closures"."removed_on" IS NULL OR "office_closures"."removed_on" >= "office_closures"."added_on")
);
--> statement-breakpoint
ALTER TABLE "office_closures" ADD CONSTRAINT "office_closures_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "office_closures" ADD CONSTRAINT "office_closures_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "office_closures_active_day_uq" ON "office_closures" USING btree ("closed_on") WHERE "office_closures"."kind" = 'one_off' AND "office_closures"."removed_on" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "office_closures_active_holiday_uq" ON "office_closures" USING btree ("holiday_key") WHERE "office_closures"."kind" = 'observed_holiday' AND "office_closures"."removed_on" IS NULL;