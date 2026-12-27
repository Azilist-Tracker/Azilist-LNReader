ALTER TABLE `Chapter` ADD `excluded` integer DEFAULT false;--> statement-breakpoint
DROP INDEX IF EXISTS `chapterNovelVisibleIndex`;--> statement-breakpoint
CREATE INDEX `chapterNovelShownIndex` ON `Chapter` (`novelId`,`unread`,`hidden`,`duplicate`,`excluded`);