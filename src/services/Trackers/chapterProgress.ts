/** What the chapters of a novel and the progress of a tracker say of each other. */
import type { ChapterInfo } from '@database/types';
import { getTrackNumber } from '@utils/chapterEdition';

type NumberedChapter = Parameters<typeof getTrackNumber>[0] &
  Pick<ChapterInfo, 'id' | 'unread'>;

/**
 * The chapters read elsewhere: from the first one up to the tracker's number,
 * stopping where the numbers go down (a volume starting at 1 again). Below
 * chapter 1 nothing was read yet: a prologue numbered 0 stays unread.
 */
export const getChaptersReadElsewhere = <T extends NumberedChapter>(
  chapters: T[],
  progress: number,
): T[] => {
  if (progress < 1) {
    return [];
  }
  const read: T[] = [];
  let previous = 0;
  for (const chapter of chapters) {
    const number = getTrackNumber(chapter);
    if (number < 0) {
      continue;
    }
    if (number < previous || number > progress) {
      break;
    }
    previous = number;
    read.push(chapter);
  }
  return read.filter(chapter => chapter.unread);
};

/** The last chapter read here without a gap, whatever the order of the source. */
export const getLastReadNumber = (chapters: NumberedChapter[]): number => {
  const sorted = chapters
    .map(chapter => ({ number: getTrackNumber(chapter), chapter }))
    .filter(({ number }) => number >= 0)
    .sort((a, b) => a.number - b.number);
  const firstUnread = sorted.findIndex(({ chapter }) => chapter.unread);
  const read = firstUnread < 0 ? sorted : sorted.slice(0, firstUnread);
  return read.at(-1)?.number ?? 0;
};
