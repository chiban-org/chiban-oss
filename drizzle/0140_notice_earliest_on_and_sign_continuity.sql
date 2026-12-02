ALTER TABLE "notice_items" ADD COLUMN "earliest_on" date;--> statement-breakpoint
ALTER TABLE "notice_proofs" ADD COLUMN "continuity_attested_on" date;--> statement-breakpoint
ALTER TABLE "notice_proofs" ADD COLUMN "continuity_attested_by" uuid;--> statement-breakpoint
CREATE FUNCTION allow_notice_proof_continuity_only() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(NEW) - 'continuity_attested_on' - 'continuity_attested_by') = (to_jsonb(OLD) - 'continuity_attested_on' - 'continuity_attested_by')
    AND OLD.continuity_attested_on IS NULL
    AND OLD.continuity_attested_by IS NULL
    AND NEW.continuity_attested_on IS NOT NULL
    AND NEW.continuity_attested_by IS NOT NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'notice proofs are insert-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER notice_proofs_immutable ON notice_proofs;
--> statement-breakpoint
CREATE TRIGGER notice_proofs_update_continuity_only BEFORE UPDATE ON notice_proofs FOR EACH ROW EXECUTE FUNCTION allow_notice_proof_continuity_only();
--> statement-breakpoint
CREATE TRIGGER notice_proofs_no_delete BEFORE DELETE ON notice_proofs FOR EACH ROW EXECUTE FUNCTION reject_notice_proof_change();
