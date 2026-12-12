ALTER TABLE `ShopeeAccount` ADD COLUMN `operationalAmount` DECIMAL(15, 0) NOT NULL DEFAULT 0;

-- Preserve the most recently saved amount, not necessarily the latest business date.
UPDATE `ShopeeAccount` AS account
JOIN (
    SELECT `shopeeAccountId`, `amount`,
        ROW_NUMBER() OVER (PARTITION BY `shopeeAccountId` ORDER BY `updatedAt` DESC, `date` DESC, `createdAt` DESC) AS position
    FROM `ShopeeDailyOperationalExpense`
) AS latest ON latest.`shopeeAccountId` = account.`id` AND latest.position = 1
SET account.`operationalAmount` = latest.`amount`;

DROP TABLE `ShopeeDailyOperationalExpense`;
