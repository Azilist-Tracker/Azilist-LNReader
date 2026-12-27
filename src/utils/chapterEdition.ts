/**
 * Chapter edition: a chapter counted as something else, another chapter
 * number or a volume holding one chapter (`start`) or several (`start`-`end`).
 * The chapter keeps its name; trackers get the last number given.
 * The same rules as the Komikku fork's `ChapterEdition.kt`.
 */
export interface ChapterEdition {
  isVolume: boolean;
  start: number;
  end?: number;
}

type EditedChapter = {
  editionVolume?: boolean | null;
  editionStart?: number | null;
  editionEnd?: number | null;
};

const NUMBER = /^\d+(?:[.,]\d+)?$/;
const RANGE = /^(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)$/;

const toNumber = (text: string) => Number(text.replace(',', '.'));

/** 5.1000000000000005 -> 5.1 */
const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

export const getChapterEdition = (
  chapter: EditedChapter,
): ChapterEdition | undefined =>
  chapter.editionStart == null
    ? undefined
    : {
        isVolume: !!chapter.editionVolume,
        start: chapter.editionStart,
        ...(chapter.editionEnd == null ? {} : { end: chapter.editionEnd }),
      };

/**
 * Reads what was typed: a chapter takes one number ("3"), a volume one or a
 * range ("2" or "2-4"). Undefined when it can't be read.
 */
export const parseChapterEdition = (
  isVolume: boolean,
  text: string,
): ChapterEdition | undefined => {
  const typed = text.trim();
  if (NUMBER.test(typed)) {
    return { isVolume, start: toNumber(typed) };
  }
  const range = isVolume ? typed.match(RANGE) : null;
  if (!range) {
    return undefined;
  }
  const start = toNumber(range[1]);
  const end = toNumber(range[2]);
  if (end < start) {
    return undefined;
  }
  return end === start ? { isVolume, start } : { isVolume, start, end };
};

export const formatChapterEdition = ({ start, end }: ChapterEdition) =>
  end === undefined ? String(start) : `${start}-${end}`;

/** Trackers receive the last number given, else the chapter's own number. */
export const getTrackNumber = (
  chapter: EditedChapter & { recognizedNumber?: number | null },
): number =>
  chapter.editionEnd ?? chapter.editionStart ?? chapter.recognizedNumber ?? -1;

/** One chapter in the Chapter edition window. */
export interface ChapterEditionRow {
  chapterId: number;
  name: string;
  isVolume: boolean;
  text: string;
  /** Typed by hand: autofill leaves it alone. */
  typed: boolean;
  /** The chapter's own number, whose decimal part autofill keeps. */
  ownNumber?: number;
}

export const toChapterEditionRow = (
  chapter: EditedChapter & {
    id: number;
    name: string;
    recognizedNumber?: number | null;
  },
): ChapterEditionRow => {
  const edition = getChapterEdition(chapter);
  const own = chapter.recognizedNumber;
  return {
    chapterId: chapter.id,
    name: chapter.name,
    isVolume: edition?.isVolume ?? false,
    text: edition ? formatChapterEdition(edition) : '',
    typed: !!edition,
    ownNumber: own != null && own >= 0 ? own : undefined,
  };
};

export const isInvalidEditionRow = (row: ChapterEditionRow) =>
  row.text.trim() !== '' && !parseChapterEdition(row.isVolume, row.text);

/**
 * `text` typed in the row at `index`. A chapter number fills the chapters
 * after it that were not typed by hand (3 -> 4, 5, 6...); volumes are skipped
 * and a chapter typed by hand stops it. A chapter whose own number has a
 * decimal part keeps it: 10, 10.5, 11 with 20 typed -> 20, 20.5, 21.
 */
export const typeInEditionRow = (
  rows: ChapterEditionRow[],
  index: number,
  text: string,
): ChapterEditionRow[] => {
  const row = rows[index];
  if (!row) {
    return rows;
  }
  const next = rows.slice();
  next[index] = { ...row, text, typed: text.trim() !== '' };
  const edition = parseChapterEdition(row.isVolume, text);
  if (row.isVolume || !edition) {
    return next;
  }
  let last = edition.start;
  let previousOwn = row.ownNumber;
  for (let i = index + 1; i < next.length; i++) {
    const after = next[i];
    if (after.isVolume) {
      continue;
    }
    if (after.typed) {
      break;
    }
    const own = after.ownNumber;
    if (own === undefined) {
      last = round4(last + 1);
    } else if (own % 1 !== 0) {
      const sameChapter =
        previousOwn !== undefined &&
        Math.floor(own) === Math.floor(previousOwn);
      last = round4(
        Math.floor(last) + (sameChapter ? 0 : 1) + (own - Math.floor(own)),
      );
    } else {
      last = Math.floor(last) + 1;
    }
    previousOwn = own;
    next[i] = { ...after, text: String(last) };
  }
  return next;
};

type NumberedChapter = EditedChapter & { recognizedNumber?: number | null };

/**
 * How many whole chapter numbers no chapter of the list covers, from the first
 * to the last. An edited volume (2-4) covers every number of its range.
 */
export const countMissingChapters = (
  chapters: readonly NumberedChapter[],
): number => {
  const ranges = chapters
    .map(chapter => {
      const first = chapter.editionStart ?? chapter.recognizedNumber ?? -1;
      return [Math.floor(first), Math.floor(getTrackNumber(chapter))] as const;
    })
    .filter(([first]) => first >= 0)
    .sort((a, b) => a[0] - b[0]);
  let missing = 0;
  let covered = 0;
  for (const [first, last] of ranges) {
    missing += Math.max(0, first - covered - 1);
    covered = Math.max(covered, last);
  }
  return missing;
};
