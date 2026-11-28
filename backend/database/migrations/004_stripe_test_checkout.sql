ALTER TABLE payments MODIFY COLUMN payment_method
  ENUM('cash','simulated_online','bank','other','stripe') NOT NULL DEFAULT 'cash';

CREATE TABLE IF NOT EXISTS stripe_checkouts (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  bill_id INT NOT NULL,
  subscriber_user_id INT NOT NULL,
  amount_cents INT UNSIGNED NOT NULL,
  expires_at INT UNSIGNED NOT NULL,
  session_id VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
  payment_id INT NULL,
  status ENUM('open','expired','paid','refund_pending','refunded') NOT NULL DEFAULT 'open',
  open_bill_id INT GENERATED ALWAYS AS (CASE WHEN status='open' THEN bill_id END) STORED UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
