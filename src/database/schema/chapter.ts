import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const chapter = sqliteTable(
  'Chapter',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    novelId: integer('novelId').notNull(),
    path: text('path').notNull(),
    name: text('name').notNull(),
    releaseTime: text('releaseTime'),
    bookmark: integer('bookmark', { mode: 'boolean' }).default(false),
    unread: integer('unread', { mode: 'boolean' }).default(true),
    readTime: text('readTime'),
    isDownloaded: integer('isDownloaded', { mode: 'boolean' }).default(false),
    updatedTime: text('updatedTime'),
    chapterNumber: real('chapterNumber'),
    page: text('page').default('1'),
    position: integer('position').default(0),
    progress: integer('progress'),
    scanlator: text('scanlator'),
    timeSpent: integer('timeSpent').default(0),
    // Azilist: the number read in the chapter's name (-1: none); null until read.
    recognizedNumber: real('recognizedNumber'),
    // Azilist: hidden by hand, and hidden as the copy of another chapter.
    hidden: integer('hidden', { mode: 'boolean' }).default(false),
    duplicate: integer('duplicate', { mode: 'boolean' }).default(false),
    // Azilist: from a translator group the novel's settings leave out.
    excluded: integer('excluded', { mode: 'boolean' }).default(false),
    // Azilist: chapter edition, the number (or volumes) the chapter counts as.
    editionVolume: integer('editionVolume', { mode: 'boolean' }),
    editionStart: real('editionStart'),
    editionEnd: real('editionEnd'),
  },
  table => [
    uniqueIndex('chapter_novel_path_unique').on(table.novelId, table.path),
    index('chapterNovelIdIndex').on(
      table.novelId,
      table.position,
      table.page,
      table.id,
    ),
    index('chapterDownloadedNovelIndex')
      .on(table.novelId)
      .where(sql`"isDownloaded" = 1`),
    // Serve the per-row novel stats trigger, history and updates as seeks
    // instead of scans over a novel's (or every) chapter.
    index('chapterNovelUnreadIndex').on(table.novelId, table.unread),
    // Azilist: the same counts, for the chapters the list shows.
    index('chapterNovelShownIndex').on(
      table.novelId,
      table.unread,
      table.hidden,
      table.duplicate,
      table.excluded,
    ),
    index('chapterNovelReadTimeIndex')
      .on(table.novelId, table.readTime)
      .where(sql`"readTime" IS NOT NULL`),
    index('chapterNovelUpdatedTimeIndex')
      .on(table.novelId, table.updatedTime)
      .where(sql`"updatedTime" IS NOT NULL`),
  ],
);

export type ChapterRow = typeof chapter.$inferSelect;
export type ChapterInsert = typeof chapter.$inferInsert;
