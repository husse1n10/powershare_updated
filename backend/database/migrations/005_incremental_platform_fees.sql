-- A null count marks pre-migration rows until their existing receipts have been carried forward.
SET @received_count_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'platform_fee_collections' AND COLUMN_NAME = 'received_subscriber_count'
);
SET @sql := IF(@received_count_exists = 0,
  'ALTER TABLE platform_fee_collections ADD COLUMN received_subscriber_count INT NULL DEFAULT NULL, ADD COLUMN received_amount_usd DECIMAL(12,4) NOT NULL DEFAULT 0',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS platform_fee_received_subscribers (
  collection_id BIGINT NOT NULL,
  subscriber_id INT NOT NULL,
  PRIMARY KEY (collection_id, subscriber_id),
  FOREIGN KEY (collection_id) REFERENCES platform_fee_collections(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

START TRANSACTION;
-- Legacy receipts stored a count, not subscriber IDs. Treat all subscriptions
-- eligible and already entered when the receipt was recorded as covered. This
-- errs on the side of avoiding a second charge when the old roster is ambiguous.
INSERT INTO platform_fee_received_subscribers (collection_id, subscriber_id)
SELECT DISTINCT pfc.id, s.subscriber_id
FROM platform_fee_collections pfc
JOIN subscriptions s ON s.owner_id = pfc.owner_id
WHERE pfc.status = 'received' AND pfc.received_subscriber_count IS NULL
  AND s.created_at <= COALESCE(pfc.received_at, pfc.updated_at)
  AND s.start_date <= LAST_DAY(STR_TO_DATE(CONCAT(pfc.year, '-', LPAD(pfc.month, 2, '0'), '-01'), '%Y-%m-%d'))
  AND (s.end_date IS NULL OR s.end_date >= STR_TO_DATE(CONCAT(pfc.year, '-', LPAD(pfc.month, 2, '0'), '-01'), '%Y-%m-%d'));

UPDATE platform_fee_collections
SET received_subscriber_count = IF(status = 'received', subscriber_count, 0),
    received_amount_usd = IF(status = 'received', expected_amount_usd, 0)
WHERE received_subscriber_count IS NULL;
COMMIT;

ALTER TABLE platform_fee_collections MODIFY COLUMN received_subscriber_count INT NOT NULL DEFAULT 0;
