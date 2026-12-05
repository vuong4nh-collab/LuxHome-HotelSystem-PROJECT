CREATE TABLE IF NOT EXISTS guest_payment_tokens (
  id INT NOT NULL AUTO_INCREMENT,
  token_hash CHAR(64) NOT NULL,
  resource_type ENUM('booking', 'order') NOT NULL,
  resource_id INT NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_guest_payment_tokens_hash (token_hash),
  KEY idx_guest_payment_tokens_resource (resource_type, resource_id),
  KEY idx_guest_payment_tokens_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
