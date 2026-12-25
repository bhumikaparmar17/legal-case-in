-- Phase 5: new columns so case fees, due write-offs, a payment's case and its mode are saved.
--
-- 1. Take a backup of the database first.
-- 2. Select your database (locally legalcase_db; on Railway usually "railway"), then run this file once.
--
-- It only ADDS columns. Existing rows and data are not changed, and old records stay blank.
-- "Duplicate column name" means that column already exists, which is harmless.

ALTER TABLE casemaster ADD COLUMN TotalFees DECIMAL(10,2) DEFAULT NULL;
ALTER TABLE billing    ADD COLUMN WrittenOff DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE payment    ADD COLUMN CaseId INT DEFAULT NULL;
ALTER TABLE payment    ADD COLUMN PaymentMode VARCHAR(50) DEFAULT NULL;
