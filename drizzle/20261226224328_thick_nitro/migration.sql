ALTER TABLE `Chapter` ADD `recognizedNumber` real;--> statement-breakpoint
ALTER TABLE `Chapter` ADD `hidden` integer DEFAULT false;--> statement-breakpoint
ALTER TABLE `Chapter` ADD `duplicate` integer DEFAULT false;--> statement-breakpoint
ALTER TABLE `Chapter` ADD `editionVolume` integer;--> statement-breakpoint
ALTER TABLE `Chapter` ADD `editionStart` real;--> statement-breakpoint
ALTER TABLE `Chapter` ADD `editionEnd` real;--> statement-breakpoint
ALTER TABLE `Novel` ADD `duplicateRule` text;--> statement-breakpoint
CREATE INDEX `chapterNovelVisibleIndex` ON `Chapter` (`novelId`,`unread`,`hidden`,`duplicate`);