import type { ChapterInfo } from '@database/types';
import { getChapterEdition, getTrackNumber } from '@utils/chapterEdition';
import { parseChapterNumber } from '@utils/parseChapterNumber';

/** The number trackers get for a chapter: its edition, its name's, or its source's. */
export const getReadChapterNumber = (
  novelName: string,
  chapter: ChapterInfo,
): number => {
  if (getChapterEdition(chapter)) {
    return getTrackNumber(chapter);
  }
  const fromName = parseChapterNumber(novelName, chapter.name);
  return fromName >= 0 ? fromName : (chapter.chapterNumber ?? -1);
};
