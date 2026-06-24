-- ============================================================
-- Market Intelligence Platform - Database Setup Script
-- Run this script in phpMyAdmin or MySQL CLI to initialize
-- the database and table structure.
-- ============================================================

CREATE DATABASE IF NOT EXISTS `market_intelligence_db`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `market_intelligence_db`;

DROP TABLE IF EXISTS `sales_transactions`;

CREATE TABLE `sales_transactions` (
  `transaction_id` INT NOT NULL AUTO_INCREMENT,
  `date` DATE NOT NULL,
  `product_name` VARCHAR(255) NOT NULL,
  `category` VARCHAR(150) NOT NULL,
  `quantity_sold` INT NOT NULL DEFAULT 0,
  `unit_price` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `total_revenue` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  `customer_id` VARCHAR(100) NOT NULL,
  `store_location` VARCHAR(150) NOT NULL DEFAULT 'Online',
  `payment_method` VARCHAR(50) NOT NULL DEFAULT 'Credit Card',
  `customer_gender` VARCHAR(50) DEFAULT 'Unknown',
  PRIMARY KEY (`transaction_id`),
  INDEX `idx_date` (`date`),
  INDEX `idx_category` (`category`),
  INDEX `idx_store` (`store_location`),
  INDEX `idx_customer` (`customer_id`),
  INDEX `idx_product` (`product_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
