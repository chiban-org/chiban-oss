CREATE TABLE "lifecycle_transitions_applied" (
	"id" text PRIMARY KEY NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_by" text NOT NULL,
	"affected" integer NOT NULL
);
