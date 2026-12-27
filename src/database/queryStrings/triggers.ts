/**
 * Azilist: chapters hidden by hand, as the copy of another one or for their group
 * don't count, so the badges match what the list shows.
 */
export const VISIBLE_CHAPTER =
  'Chapter.hidden IS NOT 1 AND Chapter.duplicate IS NOT 1 AND Chapter.excluded IS NOT 1';

export const createNovelTriggerQueryInsert = `CREATE TRIGGER IF NOT EXISTS update_novel_stats 
AFTER INSERT ON Chapter
BEGIN
    UPDATE Novel
    SET 
        totalChapters = totalChapters + CASE WHEN NEW.hidden = 1 OR NEW.duplicate = 1 OR NEW.excluded = 1 THEN 0 ELSE 1 END,
        chaptersDownloaded = chaptersDownloaded + CASE WHEN NEW.isDownloaded = 1 AND NEW.hidden IS NOT 1 AND NEW.duplicate IS NOT 1 AND NEW.excluded IS NOT 1 THEN 1 ELSE 0 END,
        chaptersUnread = chaptersUnread + CASE WHEN NEW.unread = 1 AND NEW.hidden IS NOT 1 AND NEW.duplicate IS NOT 1 AND NEW.excluded IS NOT 1 THEN 1 ELSE 0 END,
        lastUpdatedAt = CASE 
            WHEN NEW.updatedTime IS NOT NULL 
                 AND (
                    lastUpdatedAt IS NULL
                    OR julianday(NEW.updatedTime) > julianday(lastUpdatedAt)
                 )
            THEN NEW.updatedTime
            ELSE lastUpdatedAt
        END
    WHERE id = NEW.novelId;
END;

`;
export const createNovelTriggerQueryUpdate = `CREATE TRIGGER IF NOT EXISTS update_novel_stats_on_update 
AFTER UPDATE OF isDownloaded, unread, readTime, updatedTime, hidden, duplicate, excluded ON Chapter
BEGIN
    UPDATE Novel
    SET 
        chaptersDownloaded = (SELECT COUNT(*) FROM Chapter WHERE Chapter.novelId = Novel.id AND Chapter.isDownloaded = 1 AND ${VISIBLE_CHAPTER}),
        chaptersUnread = (SELECT COUNT(*) FROM Chapter WHERE Chapter.novelId = Novel.id AND Chapter.unread = 1 AND ${VISIBLE_CHAPTER}),
        totalChapters = (SELECT COUNT(*) FROM Chapter WHERE Chapter.novelId = Novel.id AND ${VISIBLE_CHAPTER}),
        lastReadAt = (SELECT MAX(readTime) FROM Chapter WHERE Chapter.novelId = Novel.id AND readTime IS NOT NULL),
        lastUpdatedAt = (
            SELECT updatedTime
            FROM Chapter
            WHERE Chapter.novelId = Novel.id AND updatedTime IS NOT NULL
            ORDER BY julianday(updatedTime) DESC
            LIMIT 1
        )
    WHERE id = NEW.novelId;
END;
`;
export const createNovelTriggerQueryDelete = `CREATE TRIGGER IF NOT EXISTS update_novel_stats_on_delete 
AFTER DELETE ON Chapter
BEGIN
    UPDATE Novel
    SET 
        chaptersDownloaded = (SELECT COUNT(*) FROM Chapter WHERE Chapter.novelId = Novel.id AND Chapter.isDownloaded = 1 AND ${VISIBLE_CHAPTER}),
        chaptersUnread = (SELECT COUNT(*) FROM Chapter WHERE Chapter.novelId = Novel.id AND Chapter.unread = 1 AND ${VISIBLE_CHAPTER}),
        totalChapters = (SELECT COUNT(*) FROM Chapter WHERE Chapter.novelId = Novel.id AND ${VISIBLE_CHAPTER}),
        lastReadAt = (SELECT MAX(readTime) FROM Chapter WHERE Chapter.novelId = Novel.id AND readTime IS NOT NULL),
        lastUpdatedAt = (
            SELECT updatedTime
            FROM Chapter
            WHERE Chapter.novelId = Novel.id AND updatedTime IS NOT NULL
            ORDER BY julianday(updatedTime) DESC
            LIMIT 1
        )
    WHERE id = OLD.novelId;
END;
`;

export const createCategoryTriggerQuery = `
  CREATE TRIGGER IF NOT EXISTS add_category AFTER INSERT ON Category
  BEGIN
    UPDATE Category SET sort = (SELECT IFNULL(sort, new.id)) WHERE id = new.id;
  END;
`;
