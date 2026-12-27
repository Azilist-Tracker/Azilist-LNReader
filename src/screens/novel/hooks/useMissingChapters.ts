import { useEffect, useState } from 'react';
import type { ChapterInfo } from '@database/types';
import { getChapterNumbers } from '@database/queries/ChapterMarkQueries';
import { countMissingChapters } from '@utils/chapterEdition';

/**
 * How many chapter numbers a novel's chapters skip. `chapters` is only a
 * trigger: the list reloads when chapters are added, hidden or edited.
 */
export const useMissingChapters = (
  novelId: number | 'NO_ID' | undefined,
  chapters: ChapterInfo[],
): number => {
  const [missing, setMissing] = useState(0);

  useEffect(() => {
    if (typeof novelId !== 'number') {
      return undefined;
    }
    let cancelled = false;
    getChapterNumbers(novelId)
      .then(rows => {
        if (!cancelled) setMissing(countMissingChapters(rows));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [novelId, chapters]);

  return typeof novelId === 'number' ? missing : 0;
};
