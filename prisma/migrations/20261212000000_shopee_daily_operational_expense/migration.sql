CREATE TABLE `ShopeeDailyOperationalExpense` (
    `shopeeAccountId` INTEGER NOT NULL,
    `date` DATE NOT NULL,
    `amount` DECIMAL(15, 0) NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`shopeeAccountId`, `date`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `ShopeeDailyOperationalExpense` ADD CONSTRAINT `ShopeeDailyOperationalExpense_shopeeAccountId_fkey` FOREIGN KEY (`shopeeAccountId`) REFERENCES `ShopeeAccount`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
