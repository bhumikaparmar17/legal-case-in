-- A payment's bill is saved, and one client can have several consultancies.
--
-- 1. Take a backup of the database first.
-- 2. Select your database (locally legalcase_db; on Railway usually "railway"), then run this file once.
--
-- It only ADDS one column and one new table. Existing rows are not changed.
-- "Duplicate column name" means that column already exists, which is harmless.

ALTER TABLE payment ADD COLUMN BillId INT DEFAULT NULL;

CREATE TABLE IF NOT EXISTS consultancy (
  ID INT NOT NULL AUTO_INCREMENT,
  ClientId INT NOT NULL,
  ConsultDate VARCHAR(50) DEFAULT NULL,
  Amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  PaymentMode VARCHAR(50) DEFAULT NULL,
  Remarks TEXT DEFAULT NULL,
  PaymentId INT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (ID),
  INDEX idx_consultancy_client (ClientId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
