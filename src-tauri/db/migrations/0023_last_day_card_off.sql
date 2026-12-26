-- A card turned off because the intern's last day in APG Onboard has passed.
-- last_day_applied: the last day already acted on, so it is acted on once and an
-- administrator who turns the card on again is not overruled.
-- off_after_last_day: 1 while the card is off for that reason alone, so only such
-- a card is turned on again when the last day moves ahead or is removed.
ALTER TABLE users ADD COLUMN last_day_applied TEXT;
ALTER TABLE users ADD COLUMN off_after_last_day INTEGER NOT NULL DEFAULT 0;
