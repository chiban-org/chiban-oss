CREATE TABLE "town_payable_payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payable_id" uuid NOT NULL,
	"paid_on" date NOT NULL,
	"cents" integer NOT NULL,
	"payee_party_id" uuid,
	"payee_name" text NOT NULL,
	"method" text NOT NULL,
	"reference" text NOT NULL,
	"ledger_entry_id" uuid,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "town_payable_payouts_cents_check" CHECK ("town_payable_payouts"."cents" > 0)
);
--> statement-breakpoint
ALTER TABLE "town_payable_payouts" ADD CONSTRAINT "town_payable_payouts_payable_id_town_payables_id_fk" FOREIGN KEY ("payable_id") REFERENCES "public"."town_payables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "town_payable_payouts" ADD CONSTRAINT "town_payable_payouts_payee_party_id_project_parties_id_fk" FOREIGN KEY ("payee_party_id") REFERENCES "public"."project_parties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "town_payable_payouts" ADD CONSTRAINT "town_payable_payouts_ledger_entry_id_ledger_entries_id_fk" FOREIGN KEY ("ledger_entry_id") REFERENCES "public"."ledger_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "town_payable_payouts_payable_idx" ON "town_payable_payouts" USING btree ("payable_id");