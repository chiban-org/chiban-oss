CREATE TABLE "operation_of_law_outcomes" (
	"application_id" uuid PRIMARY KEY NOT NULL,
	"rule_key" text NOT NULL,
	"rule_version" integer NOT NULL,
	"trigger" text NOT NULL,
	"result" text NOT NULL,
	"due_on" date NOT NULL,
	"fired_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "operation_of_law_outcomes" ADD CONSTRAINT "operation_of_law_outcomes_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;