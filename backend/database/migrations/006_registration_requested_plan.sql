-- Existing applications retain their current status and have no requested plan.
SET @requested_plan_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'registration_applications' AND COLUMN_NAME = 'requested_plan_id'
);
SET @sql := IF(@requested_plan_exists = 0,
  'ALTER TABLE registration_applications ADD COLUMN requested_plan_id INT NULL AFTER generator_id, ADD CONSTRAINT fk_registration_requested_plan FOREIGN KEY (requested_plan_id) REFERENCES plans(id) ON DELETE RESTRICT',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
