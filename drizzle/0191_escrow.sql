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
ALTER TABLE "escrow_entries" ADD CONSTRAINT "escrow_entries_account_id_escrow_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."escrow_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "escrow_entries" ADD CONSTRAINT "escrow_entries_ledger_entry_id_ledger_entries_id_fk" FOREIGN KEY ("ledger_entry_id") REFERENCES "public"."ledger_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "escrow_entries" ADD CONSTRAINT "escrow_entries_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "escrow_accounts_case_idx" ON "escrow_accounts" USING btree ("case_kind","case_id");--> statement-breakpoint
CREATE UNIQUE INDEX "escrow_accounts_open_kind_uq" ON "escrow_accounts" USING btree ("case_kind","case_id","escrow_kind") WHERE "escrow_accounts"."closed_on" is null;--> statement-breakpoint
CREATE INDEX "escrow_entries_account_idx" ON "escrow_entries" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE "ledger_allocations" ADD CONSTRAINT "ledger_allocations_escrow_fields" CHECK ("ledger_allocations"."target_kind" <> 'escrow_deposit'
        or ("ledger_allocations"."fee_assessment_id" is null and "ledger_allocations"."fee_code" is null and "ledger_allocations"."fine_id" is null));