ALTER TABLE bookings
  ADD COLUMN short_code VARCHAR(9) NULL AFTER booking_code,
  ADD COLUMN eta VARCHAR(5) NULL,
  ADD COLUMN checkout_requested_at DATETIME NULL,
  ADD COLUMN checkout_request_note VARCHAR(255) NULL,
  ADD COLUMN late_checkout_requested TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN checked_in_by INT NULL,
  ADD COLUMN checked_out_by INT NULL;

UPDATE bookings
SET short_code = CONCAT(
  'LX-',
  SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789', MOD(id - 1, 31) + 1, 1),
  SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789', MOD(FLOOR((id - 1) / 31), 31) + 1, 1),
  SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789', MOD(FLOOR((id - 1) / 961), 31) + 1, 1),
  SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789', MOD(FLOOR((id - 1) / 29791), 31) + 1, 1),
  SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789', MOD(FLOOR((id - 1) / 923521), 31) + 1, 1),
  SUBSTRING('ABCDEFGHJKMNPQRSTUVWXYZ23456789', MOD(FLOOR((id - 1) / 28629151), 31) + 1, 1)
)
WHERE short_code IS NULL;

ALTER TABLE bookings
  MODIFY COLUMN short_code VARCHAR(9) NOT NULL,
  ADD UNIQUE KEY uq_bookings_short_code (short_code),
  MODIFY COLUMN status ENUM(
    'Pending','Confirmed','PreCheckedIn','CheckedIn','CheckedOut','Cancelled','NoShow'
  ) NOT NULL DEFAULT 'Pending';

ALTER TABLE stay_registrations
  ADD COLUMN id_number_last4 VARCHAR(4) NULL AFTER doc_number_enc,
  ADD COLUMN phone VARCHAR(30) NULL AFTER id_number_last4,
  ADD COLUMN is_primary TINYINT(1) NOT NULL DEFAULT 0 AFTER phone;

CREATE INDEX idx_bookings_checkout_requested_at ON bookings(checkout_requested_at);
