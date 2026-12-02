CREATE OR REPLACE FUNCTION allow_notice_proof_continuity_only() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(NEW) - 'continuity_attested_on' - 'continuity_attested_by') = (to_jsonb(OLD) - 'continuity_attested_on' - 'continuity_attested_by')
    AND OLD.continuity_attested_on IS NULL
    AND OLD.continuity_attested_by IS NULL
    AND NEW.continuity_attested_on IS NOT NULL
    AND NEW.continuity_attested_by IS NOT NULL
    AND OLD.method = 'sign_posting'
    AND EXISTS (SELECT 1 FROM notice_items WHERE notice_items.id = OLD.item_id AND notice_items.channel = 'on_property_sign') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'notice proofs are insert-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE FUNCTION check_notice_proof_continuity_on_insert() RETURNS trigger AS $$
BEGIN
  IF NEW.continuity_attested_on IS NULL AND NEW.continuity_attested_by IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.continuity_attested_on IS NOT NULL
    AND NEW.continuity_attested_by IS NOT NULL
    AND NEW.method = 'sign_posting'
    AND EXISTS (SELECT 1 FROM notice_items WHERE notice_items.id = NEW.item_id AND notice_items.channel = 'on_property_sign') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'sign continuity needs both the date and the attesting user, on a sign posting proof';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER notice_proofs_continuity_on_insert BEFORE INSERT ON notice_proofs FOR EACH ROW EXECUTE FUNCTION check_notice_proof_continuity_on_insert();
