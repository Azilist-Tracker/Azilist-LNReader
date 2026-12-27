/**
 * Azilist: what is kept about a chapter besides what its source says. The number
 * read in its name, whether it is hidden (by hand, or as the copy of another
 * chapter), and its chapter edition. Kept as marks on the chapter rows, so
 * every list, count and next/previous lookup follows the same rule.
 */
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Transaction } from '@op-engineering/op-sqlite';
import { dbManager } from '@database/db';
import { chapterSchema, novelSchema } from '@database/schema';
import {
  createNovelTriggerQueryUpdate,
  VISIBLE_CHAPTER,
} from '@database/queryStrings/triggers';
import { parseChapterNumber } from '@utils/parseChapterNumber';
import type { ChapterEdition } from '@utils/chapterEdition';

/** What a novel's settings leave out of its chapters by themselves. */
export interface DuplicateRule {
  /** One chapter is kept per number, the others are hidden as its copies. */
  keep?: 'first' | 'last';
  /** Groups left out: their chapters never stand for the copies of others. */
  excludedScanlators?: string[];
}

export const parseDuplicateRule = (
  rule: string | null | undefined,
): DuplicateRule | undefined => {
  if (!rule) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(rule) as DuplicateRule;
    return parsed.keep === 'first' ||
      parsed.keep === 'last' ||
      parsed.excludedScanlators?.length
      ? parsed
      : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The number of a chapter as its name says it (trackers have always been given
 * that one), else the one its source gives. -1 when neither does: such a
 * chapter has no copies and no place among the numbered ones.
 */
export const recognizeChapterNumber = (
  novelName: string,
  chapterName: string,
  sourceNumber?: number | null,
): number => {
  const fromName = parseChapterNumber(novelName, chapterName);
  if (Number.isFinite(fromName) && fromName >= 0) {
    return fromName;
  }
  return sourceNumber != null && sourceNumber >= 0 ? sourceNumber : -1;
};

/** Reads the number of the chapters saved before numbers were kept. */
export const ensureRecognizedNumbers = async (
  novelId: number,
): Promise<void> => {
  const rows = await dbManager
    .select({
      id: chapterSchema.id,
      name: chapterSchema.name,
      novelName: novelSchema.name,
    })
    .from(chapterSchema)
    .innerJoin(novelSchema, eq(novelSchema.id, chapterSchema.novelId))
    .where(
      and(
        eq(chapterSchema.novelId, novelId),
        isNull(chapterSchema.recognizedNumber),
      ),
    )
    .all();
  if (!rows.length) {
    return;
  }
  const numbers = rows.map(row => [
    row.id,
    recognizeChapterNumber(row.novelName, row.name),
  ]);
  await dbManager.writeRaw(async tx => {
    await tx.execute(
      `WITH read(id, number) AS (
         SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]')
         FROM json_each(?))
       UPDATE Chapter SET recognizedNumber = read.number
       FROM read WHERE Chapter.id = read.id`,
      [JSON.stringify(numbers)],
    );
  });
};

const recountNovel = async (tx: Transaction, novelId: number) => {
  await tx.execute(
    `UPDATE Novel SET
       chaptersUnread = (SELECT COUNT(*) FROM Chapter WHERE Chapter.novelId = Novel.id AND Chapter.unread = 1 AND ${VISIBLE_CHAPTER}),
       chaptersDownloaded = (SELECT COUNT(*) FROM Chapter WHERE Chapter.novelId = Novel.id AND Chapter.isDownloaded = 1 AND ${VISIBLE_CHAPTER}),
       totalChapters = (SELECT COUNT(*) FROM Chapter WHERE Chapter.novelId = Novel.id AND ${VISIBLE_CHAPTER})
     WHERE id = ?`,
    [novelId],
  );
};

const markDuplicates = async (
  tx: Transaction,
  novelId: number,
  rule: DuplicateRule | undefined,
) => {
  await tx.execute(
    `UPDATE Chapter SET excluded = NOT excluded
     WHERE novelId = ? AND (excluded IS 1) IS NOT (
       IFNULL(scanlator, '') != ''
       AND scanlator IN (SELECT value FROM json_each(?)))`,
    [novelId, JSON.stringify(rule?.excludedScanlators ?? [])],
  );
  if (!rule?.keep) {
    await tx.execute(
      'UPDATE Chapter SET duplicate = 0 WHERE novelId = ? AND duplicate = 1',
      [novelId],
    );
    return;
  }
  const direction = rule.keep === 'last' ? 'DESC' : 'ASC';
  // A chapter hidden by hand, or of an excluded group, is out of the running:
  // it never stands for its copies, and is not marked as one. Source pages can
  // be volumes that number their chapters from 1 again, so copies are only
  // looked for within a page.
  await tx.execute(
    `UPDATE Chapter SET duplicate = NOT duplicate
     WHERE novelId = ? AND (duplicate IS 1) IS NOT (id IN (
       SELECT id FROM (
         SELECT id, ROW_NUMBER() OVER (
           PARTITION BY page, recognizedNumber
           ORDER BY julianday(releaseTime) IS NULL ${direction},
                    julianday(releaseTime) ${direction}, id ${direction}
         ) AS copy
         FROM Chapter
         WHERE novelId = ? AND recognizedNumber >= 0 AND hidden IS NOT 1
           AND excluded IS NOT 1
       ) WHERE copy > 1))`,
    [novelId, novelId],
  );
};

/** Bulk marks: the per-row counters trigger is replaced by one recount. */
const writeMarks = (
  novelId: number,
  write: (tx: Transaction) => Promise<void>,
) =>
  dbManager.writeRaw(async tx => {
    await tx.execute('DROP TRIGGER IF EXISTS update_novel_stats_on_update');
    await write(tx);
    await tx.execute(createNovelTriggerQueryUpdate);
    await recountNovel(tx, novelId);
  });

const getNovelRule = async (novelId: number) => {
  const novel = await dbManager
    .select({ duplicateRule: novelSchema.duplicateRule })
    .from(novelSchema)
    .where(eq(novelSchema.id, novelId))
    .get();
  return parseDuplicateRule(novel?.duplicateRule);
};

/** Marks the copies again, after chapters were added, renamed or hidden. */
export const refreshDuplicateChapters = async (
  novelId: number,
): Promise<void> => {
  const rule = await getNovelRule(novelId);
  if (!rule) {
    return;
  }
  await ensureRecognizedNumbers(novelId);
  await writeMarks(novelId, tx => markDuplicates(tx, novelId, rule));
};

/** Hides the copies of chapters in a novel, or shows them again (undefined). */
export const setDuplicateRule = async (
  novelId: number,
  rule: DuplicateRule | undefined,
): Promise<void> => {
  if (rule) {
    await ensureRecognizedNumbers(novelId);
  }
  await writeMarks(novelId, async tx => {
    await tx.execute('UPDATE Novel SET duplicateRule = ? WHERE id = ?', [
      rule ? JSON.stringify(rule) : null,
      novelId,
    ]);
    await markDuplicates(tx, novelId, rule);
  });
};

export const setChaptersHidden = async (
  novelId: number,
  chapterIds: number[],
  hidden: boolean,
): Promise<void> => {
  if (!chapterIds.length) {
    return;
  }
  const rule = await getNovelRule(novelId);
  await writeMarks(novelId, async tx => {
    await tx.execute(
      `UPDATE Chapter SET hidden = ?
       WHERE novelId = ? AND id IN (SELECT value FROM json_each(?))`,
      [hidden ? 1 : 0, novelId, JSON.stringify(chapterIds)],
    );
    if (rule) {
      await markDuplicates(tx, novelId, rule);
    }
  });
};

export const getHiddenChapterIds = async (
  novelId: number,
): Promise<number[]> => {
  const rows = await dbManager
    .select({ id: chapterSchema.id })
    .from(chapterSchema)
    .where(
      and(eq(chapterSchema.novelId, novelId), eq(chapterSchema.hidden, true)),
    )
    .all();
  return rows.map(row => row.id);
};

/**
 * Saves what chapters count as; a chapter without an edition goes back to its
 * own number.
 */
export const setChapterEditions = async (
  changes: { chapterId: number; edition?: ChapterEdition }[],
): Promise<void> => {
  if (!changes.length) {
    return;
  }
  const rows = changes.map(({ chapterId, edition }) => [
    chapterId,
    edition ? Number(edition.isVolume) : null,
    edition?.start ?? null,
    edition?.end ?? null,
  ]);
  await dbManager.writeRaw(async tx => {
    await tx.execute(
      `WITH typed(id, volume, first, last) AS (
         SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'),
                json_extract(value, '$[2]'), json_extract(value, '$[3]')
         FROM json_each(?))
       UPDATE Chapter
       SET editionVolume = typed.volume, editionStart = typed.first,
           editionEnd = typed.last
       FROM typed WHERE Chapter.id = typed.id`,
      [JSON.stringify(rows)],
    );
  });
};

/** What trackers need to know of a novel's chapters, in reading order. */
export const getChapterNumbers = async (novelId: number) => {
  await ensureRecognizedNumbers(novelId);
  return dbManager
    .select({
      id: chapterSchema.id,
      name: chapterSchema.name,
      path: chapterSchema.path,
      page: chapterSchema.page,
      unread: chapterSchema.unread,
      isDownloaded: chapterSchema.isDownloaded,
      bookmark: chapterSchema.bookmark,
      hidden: chapterSchema.hidden,
      duplicate: chapterSchema.duplicate,
      excluded: chapterSchema.excluded,
      readTime: chapterSchema.readTime,
      recognizedNumber: chapterSchema.recognizedNumber,
      editionVolume: chapterSchema.editionVolume,
      editionStart: chapterSchema.editionStart,
      editionEnd: chapterSchema.editionEnd,
    })
    .from(chapterSchema)
    .where(eq(chapterSchema.novelId, novelId))
    .orderBy(
      asc(sql`CAST(${chapterSchema.page} AS INTEGER)`),
      asc(chapterSchema.position),
      asc(chapterSchema.id),
    )
    .all();
};
