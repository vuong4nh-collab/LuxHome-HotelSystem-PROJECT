ALTER TABLE payments
  MODIFY COLUMN payment_method ENUM('Cash','CreditCard','BankTransfer','QRCode','Momo','ZaloPay','VNPay') DEFAULT 'Cash',
  MODIFY COLUMN status ENUM('Pending','Success','Failed','Expired','Refunded') DEFAULT 'Pending',
  ADD COLUMN provider_txn_id VARCHAR(100) NULL AFTER transaction_ref,
  ADD COLUMN raw_response JSON NULL AFTER provider_txn_id,
  ADD COLUMN expires_at DATETIME NULL AFTER paid_at,
  ADD COLUMN confirmed_by INT NULL AFTER notes,
  ADD COLUMN confirmed_at DATETIME NULL AFTER confirmed_by,
  ADD INDEX idx_payments_txn_ref (transaction_ref),
  ADD INDEX idx_payments_status_expires (status, expires_at);
