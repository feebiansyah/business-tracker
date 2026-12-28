CREATE TABLE `ShopeeAdSetAttribution` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `shopeeAccountId` INTEGER NOT NULL,
  `date` DATE NOT NULL,
  `metric` VARCHAR(16) NOT NULL,
  `tagHash` CHAR(64) NOT NULL,
  `normalizedTag` TEXT NOT NULL,
  `adSetId` INTEGER NOT NULL,
  `campaignId` INTEGER NOT NULL,
  `metaAdSetId` VARCHAR(64) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `ShopeeAdSetAttribution_source_key` (`shopeeAccountId`, `date`, `metric`, `tagHash`),
  UNIQUE INDEX `ShopeeAdSetAttribution_target_key` (`adSetId`, `date`, `metric`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
