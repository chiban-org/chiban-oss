ALTER TABLE "town_payable_payouts" ADD COLUMN "status" text DEFAULT 'paid' NOT NULL;--> statement-breakpoint
ALTER TABLE "town_payable_payouts" ADD COLUMN "refund_object_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "town_payable_payouts_refund_object_uq" ON "town_payable_payouts" USING btree ("refund_object_id");--> statement-breakpoint
ALTER TABLE "town_payable_payouts" ADD CONSTRAINT "town_payable_payouts_status_check" CHECK ("town_payable_payouts"."status" in ('paid', 'pending', 'failed')
        and ("town_payable_payouts"."status" = 'paid' or "town_payable_payouts"."refund_object_id" is not null));