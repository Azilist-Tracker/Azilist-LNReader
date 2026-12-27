import { ChapterFilterKey, ChapterOrderKey } from '@database/constants';
import type { DuplicateRule } from '@database/queries/ChapterMarkQueries';
import type { ChapterInfo, ChapterView } from '@database/types';

export const NOVEL_PAGE_INDEX_PREFIX = 'NOVEL_PAGE_INDEX_PREFIX';
export const NOVEL_SETTINGS_PREFIX = 'NOVEL_SETTINGS';
export const LAST_READ_PREFIX = 'LAST_READ_PREFIX';

export const defaultNovelSettings: NovelSettingsWithoutSort = {
  showChapterTitles: true,
  filter: [],
  excludedScanlators: [],
};

export const defaultPageIndex = 0;

export interface NovelSettingsWithoutSort {
  filter: ChapterFilterKey[];
  showChapterTitles: boolean;
  sort?: ChapterOrderKey;
  excludedScanlators?: string[];
  /** Chapters hidden by hand are listed too. */
  showHidden?: boolean;
  /** One chapter per number: the first uploaded copy, or the last one. */
  hideDuplicates?: NonNullable<DuplicateRule['keep']>;
}
export interface NovelSettings extends NovelSettingsWithoutSort {
  sort: ChapterOrderKey;
}

/** Which chapters the queries of a novel leave out, from its settings. */
export const getChapterView = (
  settings: NovelSettingsWithoutSort | undefined,
): ChapterView | string[] | undefined => {
  const byNumber =
    settings?.sort === 'numberAsc' || settings?.sort === 'numberDesc';
  if (!settings || (!settings.showHidden && !byNumber)) {
    return settings?.excludedScanlators;
  }
  return {
    excludedScanlators: settings.excludedScanlators,
    showHidden: settings.showHidden,
    byNumber,
  };
};

/** For next and previous: the view, and the chapter they start from. */
export const withCurrentChapter = (
  view: ChapterView | string[] | undefined,
  current: ChapterInfo,
): ChapterView | string[] | undefined => {
  const settings = Array.isArray(view) ? { excludedScanlators: view } : view;
  // Without either, the position alone tells what comes next.
  return settings?.byNumber || current.duplicate
    ? { ...settings, current }
    : view;
};

export const getDuplicateRule = (
  settings: NovelSettingsWithoutSort,
): DuplicateRule | undefined =>
  settings.hideDuplicates || settings.excludedScanlators?.length
    ? {
        ...(settings.hideDuplicates && { keep: settings.hideDuplicates }),
        excludedScanlators: settings.excludedScanlators,
      }
    : undefined;

export interface BatchInfo {
  batch: number;
  total: number;
  totalChapters?: number;
}
