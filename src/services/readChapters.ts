/**
 * What follows a chapter being read, besides the chapter itself: the downloads
 * it deletes or asks for, and the trackers told of chapters marked by hand.
 */
import type { ChapterInfo, ChapterView, NovelInfo } from '@database/types';
import { getChapterNumbers } from '@database/queries/ChapterMarkQueries';
import {
  deleteChapters,
  getChaptersAfter,
} from '@database/queries/ChapterQueries';
import { getNovelById } from '@database/queries/NovelQueries';
import { getMMKVAppSettings } from '@hooks/persisted/useSettings';
import { trackChaptersMarkedRead } from '@services/Trackers/trackSync';
import { getMMKVObject, MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';

const PENDING_KEY = 'PENDING_CHAPTER_DELETIONS';
type PendingChapter = { pluginId: string; novelId: number; chapterId: number };

type NumberedChapter = Awaited<ReturnType<typeof getChapterNumbers>>[number];

/** The hidden copies of a chapter are done with it too. */
const withHiddenCopies = (
  chapters: NumberedChapter[],
  read: NumberedChapter[],
) => {
  const ids = new Set(read.map(chapter => chapter.id));
  return chapters.filter(
    chapter =>
      ids.has(chapter.id) ||
      ((chapter.duplicate || chapter.hidden || chapter.excluded) &&
        read.some(
          other =>
            other.page === chapter.page &&
            (other.recognizedNumber ?? -1) >= 0 &&
            other.recognizedNumber === chapter.recognizedNumber,
        )),
  );
};

const getDeletable = (chapters: NumberedChapter[]) => {
  const { deleteBookmarked } = getMMKVAppSettings();
  return chapters
    .filter(
      chapter =>
        chapter.isDownloaded && (deleteBookmarked || !chapter.bookmark),
    )
    .map(chapter => chapter.id);
};

/** Deletes what the reader left to delete, once no chapter is on screen. */
export const deletePendingChapters = async (): Promise<void> => {
  const pending = getMMKVObject<PendingChapter[]>(PENDING_KEY);
  if (!pending?.length) {
    return;
  }
  MMKVStorage.remove(PENDING_KEY);
  // A file that can't be deleted now is tried again the next time.
  const kept: PendingChapter[] = [];
  const byNovel = new Map<number, PendingChapter[]>();
  pending.forEach(chapter =>
    byNovel.set(chapter.novelId, [
      ...(byNovel.get(chapter.novelId) ?? []),
      chapter,
    ]),
  );
  for (const [novelId, chapters] of byNovel) {
    await deleteChapters(
      chapters[0].pluginId,
      novelId,
      chapters.map(chapter => chapter.chapterId),
    ).catch(() => kept.push(...chapters));
  }
  if (kept.length) {
    setMMKVObject(PENDING_KEY, [
      ...kept,
      ...(getMMKVObject<PendingChapter[]>(PENDING_KEY) ?? []),
    ]);
  }
};

const queueDeletion = async (novel: NovelInfo, chapter: ChapterInfo) => {
  const { deleteAfterReadSlots = -1 } = getMMKVAppSettings();
  if (deleteAfterReadSlots < 0) {
    return;
  }
  const chapters = await getChapterNumbers(novel.id);
  const listed = chapters.filter(
    item =>
      item.id === chapter.id ||
      (!item.hidden && !item.duplicate && !item.excluded),
  );
  const position = listed.findIndex(item => item.id === chapter.id);
  const done = listed[position - deleteAfterReadSlots];
  if (position < 0 || !done) {
    return;
  }
  const ids = getDeletable(withHiddenCopies(chapters, [done]));
  if (ids.length) {
    setMMKVObject(PENDING_KEY, [
      ...(getMMKVObject<PendingChapter[]>(PENDING_KEY) ?? []),
      ...ids.map(chapterId => ({
        pluginId: novel.pluginId,
        novelId: novel.id,
        chapterId,
      })),
    ]);
  }
};

/** Only while reading downloaded chapters: the current one and the next. */
const downloadAheadOf = async (
  novel: NovelInfo,
  chapter: ChapterInfo,
  view: ChapterView | string[] | undefined,
) => {
  const { downloadAhead = 0 } = getMMKVAppSettings();
  if (downloadAhead <= 0 || !chapter.isDownloaded) {
    return;
  }
  const next = await getChaptersAfter(chapter, downloadAhead, view);
  if (!next[0]?.isDownloaded) {
    return;
  }
  const missing = next.filter(item => !item.isDownloaded && item.unread);
  if (missing.length) {
    const { backgroundTasks } =
      require('@services/backgroundTasks') as typeof import('@services/backgroundTasks');
    backgroundTasks.enqueue({
      name: 'DOWNLOAD_CHAPTER',
      data: {
        novelName: novel.name,
        novelId: novel.id,
        pluginId: novel.pluginId,
        chapters: missing.map(item => ({
          chapterId: item.id,
          chapterName: item.name,
        })),
      },
    });
  }
};

/** A chapter was read to its end in the reader. */
export const afterChapterRead = async (
  novel: NovelInfo,
  chapter: ChapterInfo,
  view: ChapterView | string[] | undefined,
): Promise<void> => {
  await Promise.all([
    queueDeletion(novel, chapter),
    downloadAheadOf(novel, chapter, view),
  ]);
};

/** Chapters were marked read by hand. Resolves to whether downloads were deleted. */
export const afterMarkedRead = async (
  novelId: number,
  isMarked: (chapterId: number) => boolean,
): Promise<boolean> => {
  trackChaptersMarkedRead(novelId, isMarked).catch(() => undefined);
  const novel = getMMKVAppSettings().deleteAfterMarkedRead
    ? getNovelById(novelId)
    : undefined;
  if (!novel || novel.isLocal) {
    return false;
  }
  const chapters = await getChapterNumbers(novelId);
  const ids = getDeletable(
    withHiddenCopies(
      chapters,
      chapters.filter(chapter => isMarked(chapter.id)),
    ),
  );
  if (ids.length) {
    await deleteChapters(novel.pluginId, novelId, ids);
  }
  return ids.length > 0;
};

/** Whole novels were marked read from the library. */
export const afterNovelsMarkedRead = async (
  novelIds: number[],
): Promise<void> => {
  for (const novelId of novelIds) {
    await afterMarkedRead(novelId, () => true).catch(() => undefined);
  }
};
