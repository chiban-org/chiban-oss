CREATE TABLE "recorded_instruments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"instrument_kind" text NOT NULL,
	"recorded_on" date,
	"amount_cents" bigint,
	"book" text,
	"page" text,
	"state" text NOT NULL,
	"state_category" text NOT NULL,
	"lifecycle_key" text,
	"lifecycle_version" integer,
	"row_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
