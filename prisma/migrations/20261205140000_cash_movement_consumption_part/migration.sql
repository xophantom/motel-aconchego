-- Each stay payment says how much of it pays consumption (the rest pays the stay),
-- so a shift's Estadias/Consumos are what it actually received.
-- AlterTable
ALTER TABLE "cash_movement" ADD COLUMN "consumption_part" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- Backfill the payments already made, by the rule the app applies from now on:
-- a prepaid covers the consumption launched and not yet paid, then the stay;
-- the checkout that stands (the last one of a closed stay) pays what is left
-- of the consumption. Reversed checkouts and their reversals stay at 0.
DO $$
DECLARE
  s RECORD;
  m RECORD;
  paid NUMERIC;
  launched NUMERIC;
  part NUMERIC;
  last_out BIGINT;
BEGIN
  FOR s IN SELECT id, status, consumption_amount FROM stay WHERE type = 'room' AND status <> 'canceled' LOOP
    paid := 0;
    FOR m IN
      SELECT id, amount, occurred_at FROM cash_movement
      WHERE stay_id = s.id AND type = 'stay' AND description LIKE 'Antecipado%'
      ORDER BY occurred_at, id
    LOOP
      SELECT COALESCE(SUM(qty * unit_price), 0) INTO launched FROM consumption WHERE stay_id = s.id AND created_at <= m.occurred_at;
      part := LEAST(m.amount, GREATEST(launched - paid, 0));
      UPDATE cash_movement SET consumption_part = part WHERE id = m.id;
      paid := paid + part;
    END LOOP;
    IF s.status = 'closed' THEN
      SELECT MAX(id) INTO last_out FROM cash_movement WHERE stay_id = s.id AND type = 'stay' AND description LIKE 'Saída%';
      IF last_out IS NOT NULL THEN
        UPDATE cash_movement SET consumption_part = s.consumption_amount - paid WHERE id = last_out;
      END IF;
    END IF;
  END LOOP;
END $$;
