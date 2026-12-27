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

/** The whole numbers a chapter covers; undefined when it has none. */
const getCoveredNumbers = (
  chapter: NumberedChapter,
): readonly [first: number, last: number] | undefined => {
  const first = chapter.editionStart ?? chapter.recognizedNumber ?? -1;
  return first < 0
    ? undefined
    : [Math.floor(first), Math.floor(getTrackNumber(chapter))];
};

/**
 * The whole chapter numbers no chapter covers, from 1 to the last one, as
 * ranges in order. An edited volume (2-4) covers every number of its range.
 */
const findMissingRanges = (chapters: readonly NumberedChapter[]) => {
  const covered = chapters
    .flatMap(chapter => {
      const numbers = getCoveredNumbers(chapter);
      return numbers ? [numbers] : [];
    })
    .sort((a, b) => a[0] - b[0]);
  const missing: [first: number, last: number][] = [];
  let reached = 0;
  for (const [first, last] of covered) {
    if (first > reached + 1) {
      missing.push([reached + 1, first - 1]);
    }
    reached = Math.max(reached, last);
  }
  return missing;
};

/** How many whole chapter numbers no chapter of the list covers. */
export const countMissingChapters = (
  chapters: readonly NumberedChapter[],
): number =>
  findMissingRanges(chapters).reduce(
    (count, [first, last]) => count + last - first + 1,
    0,
  );

/** Missing chapters to write above or below a chapter of the list. */
export interface ChapterGap {
  above?: number;
  below?: number;
}

/**
 * Where the missing numbers go in the list, by chapter id: between two
 * chapters whatever way it is sorted, and before the lowest one.
 *
 * `all` is every chapter of the novel, `shownIds` those the list shows, in
 * order. A chapter the list filters out exists, so it isn't missing.
 */
export const findChapterGaps = (
  all: readonly (NumberedChapter & { id: number })[],
  shownIds: readonly number[],
  {
    complete = true,
    fromFirst = true,
  }: {
    /** Every chapter of the list is in `shownIds`. */
    complete?: boolean;
    /** Also what is missing from 1 to the lowest chapter. */
    fromFirst?: boolean;
  } = {},
): Map<number, ChapterGap> => {
  const gaps = new Map<number, ChapterGap>();
  const missing = findMissingRanges(all);
  if (!missing.length) {
    return gaps;
  }
  const missingBetween = (after: number, before: number) =>
    missing.reduce(
      (count, [first, last]) =>
        count +
        Math.max(
          0,
          Math.min(last, before - 1) - Math.max(first, after + 1) + 1,
        ),
      0,
    );
  const add = (id: number, side: keyof ChapterGap, count: number) => {
    if (count > 0) {
      gaps.set(id, { ...gaps.get(id), [side]: count });
    }
  };

  const numbersById = new Map(all.map(c => [c.id, getCoveredNumbers(c)]));
  const shown = shownIds.map(id => ({ id, numbers: numbersById.get(id) }));
  shown.forEach(({ id, numbers }, i) => {
    const previous = shown[i - 1]?.numbers;
    if (numbers && previous) {
      const [low, high] =
        previous[0] <= numbers[0] ? [previous, numbers] : [numbers, previous];
      add(id, 'above', missingBetween(low[1], high[0]));
    }
  });

  if (!fromFirst) {
    return gaps;
  }
  const lowest = Math.min(...shown.map(c => c.numbers?.[0] ?? Infinity));
  const first = shown[0];
  const last = shown[shown.length - 1];
  if (first?.numbers?.[0] === lowest && shown.length > 1) {
    add(first.id, 'above', missingBetween(0, lowest));
  } else if (complete && last?.numbers?.[0] === lowest) {
    add(last.id, 'below', missingBetween(0, lowest));
  }
  return gaps;
};
