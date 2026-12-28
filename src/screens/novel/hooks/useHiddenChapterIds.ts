import { useEffect, useState } from 'react';

import { getHiddenChapterIds } from '@database/queries/ChapterMarkQueries';
import { useNovelValue } from '@screens/novel/NovelContext';

/** The chapters of the open novel hidden by hand. */
export const useHiddenChapterIds = () => {
  const novelId = useNovelValue('novel')?.id;
  const chapters = useNovelValue('chapters');
  const [hiddenIds, setHiddenIds] = useState<number[]>([]);

  useEffect(() => {
    if (novelId === undefined) {
      return undefined;
    }
    let cancelled = false;
    // The list reloads after chapters are hidden or shown again.
    getHiddenChapterIds(novelId)
      .then(ids => {
        if (!cancelled) setHiddenIds(ids);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [novelId, chapters]);

  return hiddenIds;
};
