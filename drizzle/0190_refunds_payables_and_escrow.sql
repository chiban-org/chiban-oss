CREATE TABLE "escrow_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"escrow_kind" text NOT NULL,
	"initial_cents" integer NOT NULL,
	"opened_on" date NOT NULL,
	"closed_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "escrow_accounts_initial_check" CHECK ("escrow_accounts"."initial_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "escrow_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"cents" integer NOT NULL,
	"on" date NOT NULL,
	"ledger_entry_id" uuid,
	"professional" text,
	"document_id" uuid,
	"recorded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "escrow_entries_cents_check" CHECK ("escrow_entries"."cents" > 0),
	CONSTRAINT "escrow_entries_voucher_check" CHECK (("escrow_entries"."kind" = 'voucher') = ("escrow_entries"."professional" is not null and "escrow_entries"."document_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "refund_settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"refund_key" text NOT NULL,
	"settled_on" date NOT NULL,
	"reduced_cents" integer NOT NULL,
	"payable_cents" integer NOT NULL,
	"payable_id" uuid,
	"line_cuts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refund_settlements_amounts_check" CHECK ("refund_settlements"."reduced_cents" >= 0 and "refund_settlements"."payable_cents" >= 0 and "refund_settlements"."reduced_cents" + "refund_settlements"."payable_cents" > 0),
	CONSTRAINT "refund_settlements_payable_check" CHECK (("refund_settlements"."payable_id" is null) = ("refund_settlements"."payable_cents" = 0))
);
--> statement-breakpoint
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
CREATE TABLE "town_payables" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_kind" text NOT NULL,
	"case_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"source_key" text NOT NULL,
	"principal_cents" integer NOT NULL,
	"ledger_refundable_cents" integer NOT NULL,
	"accrual" jsonb,
	"accrues_from" date,
	"created_by_transition_id" uuid,
	"closed_on" date,
	"line_cuts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "town_payables_amounts_check" CHECK ("town_payables"."principal_cents" > 0 and "town_payables"."ledger_refundable_cents" between 0 and "town_payables"."principal_cents"),
	CONSTRAINT "town_payables_accrual_check" CHECK (("town_payables"."accrual" is null) = ("town_payables"."accrues_from" is null))
);
--> statement-breakpoint
ALTER TABLE "escrow_entries" ADD CONSTRAINT "escrow_entries_account_id_escrow_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."escrow_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "escrow_entries" ADD CONSTRAINT "escrow_entries_ledger_entry_id_ledger_entries_id_fk" FOREIGN KEY ("ledger_entry_id") REFERENCES "public"."ledger_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "escrow_entries" ADD CONSTRAINT "escrow_entries_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_settlements" ADD CONSTRAINT "refund_settlements_payable_id_town_payables_id_fk" FOREIGN KEY ("payable_id") REFERENCES "public"."town_payables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "town_payable_payouts" ADD CONSTRAINT "town_payable_payouts_payable_id_town_payables_id_fk" FOREIGN KEY ("payable_id") REFERENCES "public"."town_payables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "town_payable_payouts" ADD CONSTRAINT "town_payable_payouts_payee_party_id_project_parties_id_fk" FOREIGN KEY ("payee_party_id") REFERENCES "public"."project_parties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "town_payable_payouts" ADD CONSTRAINT "town_payable_payouts_ledger_entry_id_ledger_entries_id_fk" FOREIGN KEY ("ledger_entry_id") REFERENCES "public"."ledger_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "town_payables" ADD CONSTRAINT "town_payables_created_by_transition_id_case_transitions_id_fk" FOREIGN KEY ("created_by_transition_id") REFERENCES "public"."case_transitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "escrow_accounts_case_idx" ON "escrow_accounts" USING btree ("case_kind","case_id");--> statement-breakpoint
CREATE UNIQUE INDEX "escrow_accounts_open_kind_uq" ON "escrow_accounts" USING btree ("case_kind","case_id","escrow_kind") WHERE "escrow_accounts"."closed_on" is null;--> statement-breakpoint
CREATE INDEX "escrow_entries_account_idx" ON "escrow_entries" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "refund_settlements_case_idx" ON "refund_settlements" USING btree ("case_kind","case_id","refund_key");--> statement-breakpoint
CREATE INDEX "town_payable_payouts_payable_idx" ON "town_payable_payouts" USING btree ("payable_id");--> statement-breakpoint
CREATE INDEX "town_payables_case_idx" ON "town_payables" USING btree ("case_kind","case_id");--> statement-breakpoint
ALTER TABLE "ledger_allocations" ADD CONSTRAINT "ledger_allocations_escrow_fields" CHECK ("ledger_allocations"."target_kind" <> 'escrow_deposit'
        or ("ledger_allocations"."fee_assessment_id" is null and "ledger_allocations"."fee_code" is null and "ledger_allocations"."fine_id" is null));