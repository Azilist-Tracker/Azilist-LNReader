import { useEffect, useMemo, useState } from 'react';
import type { ChapterInfo } from '@database/types';
import { getChapterNumbers } from '@database/queries/ChapterMarkQueries';
import {
  type ChapterGap,
  countMissingChapters,
  findChapterGaps,
} from '@utils/chapterEdition';

type NumberedChapters = Awaited<ReturnType<typeof getChapterNumbers>>;

interface MissingChaptersOptions {
  novelId: number | 'NO_ID' | undefined;
  /** The chapters the list shows, in order. */
  chapters: ChapterInfo[];
  /** Every chapter of the list is loaded in `chapters`. */
  complete: boolean;
  /** Set for a novel of several pages: only that page's chapters count. */
  page?: string;
}

interface MissingChapters {
  /** Of the whole novel; 0 for one of several pages, which can each restart at 1. */
  count: number;
  gaps: ReadonlyMap<number, ChapterGap>;
  /** Some chapters were hidden by hand. */
  hasHidden: boolean;
}

const NO_ROWS: NumberedChapters = [];

/** The chapter numbers a novel skips: how many, and where in the list. */
export const useMissingChapters = ({
  novelId,
  chapters,
  complete,
  page,
}: MissingChaptersOptions): MissingChapters => {
  const [loaded, setLoaded] = useState<{
    novelId: number;
    rows: NumberedChapters;
  }>();

  // `chapters` is a trigger here: the list reloads when chapters are added,
  // hidden or edited.
  useEffect(() => {
    if (typeof novelId !== 'number') {
      return undefined;
    }
    let cancelled = false;
    getChapterNumbers(novelId)
      .then(rows => {
        if (!cancelled) setLoaded({ novelId, rows });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [novelId, chapters]);

  return useMemo(() => {
    const rows = loaded && loaded.novelId === novelId ? loaded.rows : NO_ROWS;
    return {
      hasHidden: rows.some(row => row.hidden),
      count: page === undefined ? countMissingChapters(rows) : 0,
      gaps: findChapterGaps(
        page === undefined ? rows : rows.filter(row => row.page === page),
        chapters.map(chapter => chapter.id),
        { complete, fromFirst: page === undefined },
      ),
    };
  }, [loaded, novelId, chapters, complete, page]);
};
