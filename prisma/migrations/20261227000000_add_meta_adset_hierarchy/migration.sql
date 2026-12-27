-- CreateTable
CREATE TABLE `AdSet` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `metaAdSetId` VARCHAR(100) NOT NULL,
    `campaignId` INTEGER NOT NULL,
    `name` TEXT NOT NULL,
    `metaStatus` VARCHAR(50) NULL,
    `effectiveStatus` VARCHAR(50) NULL,
    `dailyBudget` DECIMAL(18, 2) NULL,
    `lifetimeBudget` DECIMAL(18, 2) NULL,
    `startTime` DATETIME(3) NULL,
    `endTime` DATETIME(3) NULL,
    `metaCreatedAt` DATETIME(3) NULL,
    `metaUpdatedAt` DATETIME(3) NULL,
    `metadataSyncedAt` DATETIME(3) NOT NULL,
    `historySyncedThrough` DATE NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `AdSet_metaAdSetId_key`(`metaAdSetId`),
    INDEX `AdSet_campaignId_idx`(`campaignId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Ad` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `metaAdId` VARCHAR(100) NOT NULL,
    `adSetId` INTEGER NOT NULL,
    `name` TEXT NOT NULL,
    `metaStatus` VARCHAR(50) NULL,
    `effectiveStatus` VARCHAR(50) NULL,
    `metaCreatedAt` DATETIME(3) NULL,
    `metaUpdatedAt` DATETIME(3) NULL,
    `metadataSyncedAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Ad_metaAdId_key`(`metaAdId`),
    INDEX `Ad_adSetId_idx`(`adSetId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AdSetDailyMetric` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `adSetId` INTEGER NOT NULL,
    `date` DATE NOT NULL,
    `spend` DECIMAL(18, 2) NULL,
    `clickFp` INTEGER NULL,
    `cpcFp` DECIMAL(20, 6) NULL,
    `commission` DECIMAL(21, 5) NULL,
    `shopeeClicks` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `AdSetDailyMetric_date_idx`(`date`),
    UNIQUE INDEX `AdSetDailyMetric_adSetId_date_key`(`adSetId`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AdSetInsightCoverage` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `adSetId` INTEGER NOT NULL,
    `since` DATE NOT NULL,
    `until` DATE NOT NULL,
    `completedAt` DATETIME(3) NOT NULL,

    INDEX `AdSetInsightCoverage_until_idx`(`until`),
    UNIQUE INDEX `AdSetInsightCoverage_adSetId_since_until_key`(`adSetId`, `since`, `until`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `AdSet` ADD CONSTRAINT `AdSet_campaignId_fkey` FOREIGN KEY (`campaignId`) REFERENCES `Campaign`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Ad` ADD CONSTRAINT `Ad_adSetId_fkey` FOREIGN KEY (`adSetId`) REFERENCES `AdSet`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AdSetDailyMetric` ADD CONSTRAINT `AdSetDailyMetric_adSetId_fkey` FOREIGN KEY (`adSetId`) REFERENCES `AdSet`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AdSetInsightCoverage` ADD CONSTRAINT `AdSetInsightCoverage_adSetId_fkey` FOREIGN KEY (`adSetId`) REFERENCES `AdSet`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
