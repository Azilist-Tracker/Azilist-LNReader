import {
  countMissingChapters,
  findChapterGaps,
  getTrackNumber,
  isInvalidEditionRow,
  parseChapterEdition,
  toChapterEditionRow,
  typeInEditionRow,
} from '../chapterEdition';

const rowsOf = (...numbers: (number | null)[]) =>
  numbers.map((recognizedNumber, id) =>
    toChapterEditionRow({ id, name: `c${id}`, recognizedNumber }),
  );
const texts = (rows: { text: string }[]) => rows.map(row => row.text);

describe('chapterEdition', () => {
  it('reads one number for a chapter, one or a range for a volume', () => {
    expect(parseChapterEdition(false, ' 3,5 ')).toEqual({
      isVolume: false,
      start: 3.5,
    });
    expect(parseChapterEdition(false, '2-4')).toBeUndefined();
    expect(parseChapterEdition(true, '2 - 4')).toEqual({
      isVolume: true,
      start: 2,
      end: 4,
    });
    expect(parseChapterEdition(true, '4-2')).toBeUndefined();
    expect(parseChapterEdition(true, '4-4')).toEqual({
      isVolume: true,
      start: 4,
    });
    expect(parseChapterEdition(true, 'x')).toBeUndefined();
  });

  it('fills the chapters after the one typed, keeping their decimal part', () => {
    expect(texts(typeInEditionRow(rowsOf(10, 10.5, 11), 0, '20'))).toEqual([
      '20',
      '20.5',
      '21',
    ]);
    expect(
      texts(typeInEditionRow(rowsOf(71.1, 71.2, 72.1, 72.2), 0, '1')),
    ).toEqual(['1', '1.2', '2.1', '2.2']);
    expect(texts(typeInEditionRow(rowsOf(null, null), 0, '10.5'))).toEqual([
      '10.5',
      '11.5',
    ]);
  });

  it('skips volumes and stops at a chapter typed by hand', () => {
    const rows = rowsOf(1, 2, 3, 4, 5);
    rows[1].isVolume = true;
    rows[3] = { ...rows[3], text: '50', typed: true };
    expect(texts(typeInEditionRow(rows, 0, '7'))).toEqual([
      '7',
      '',
      '8',
      '50',
      '',
    ]);
  });

  it('flags only what was typed and can not be read', () => {
    const [row] = rowsOf(1);
    expect(isInvalidEditionRow(row)).toBe(false);
    expect(isInvalidEditionRow({ ...row, text: '1-2' })).toBe(true);
  });

  it('gives trackers the last number, else the number of the chapter', () => {
    expect(getTrackNumber({ recognizedNumber: 4 })).toBe(4);
    expect(
      getTrackNumber({ recognizedNumber: 4, editionStart: 6, editionEnd: 9 }),
    ).toBe(9);
    expect(getTrackNumber({})).toBe(-1);
  });

  it('counts the missing chapters, an edited volume covering its range', () => {
    expect(
      countMissingChapters([
        { recognizedNumber: 5 },
        { recognizedNumber: 1 },
        { recognizedNumber: 1.5 },
        { recognizedNumber: -1 },
      ]),
    ).toBe(3);
    expect(
      countMissingChapters([
        { recognizedNumber: 1 },
        { recognizedNumber: 2, editionStart: 2, editionEnd: 4 },
        { recognizedNumber: 5 },
      ]),
    ).toBe(0);
  });
});

describe('findChapterGaps', () => {
  const all = [2, 3, 6, 10].map((recognizedNumber, i) => ({
    id: i + 1,
    recognizedNumber,
  }));
  const gaps = (
    ids: number[],
    options?: Parameters<typeof findChapterGaps>[2],
  ) => Object.fromEntries(findChapterGaps(all, ids, options));

  it('says what is missing between chapters, and before the first', () => {
    expect(gaps([1, 2, 3, 4])).toEqual({
      1: { above: 1 },
      3: { above: 2 },
      4: { above: 3 },
    });
  });

  it('reads the same with the last chapter first', () => {
    expect(gaps([4, 3, 2, 1])).toEqual({
      3: { above: 3 },
      2: { above: 2 },
      1: { below: 1 },
    });
    // The end of the list is not known yet.
    expect(gaps([4, 3], { complete: false })).toEqual({ 3: { above: 3 } });
  });

  it('does not count a chapter the list filters out as missing', () => {
    expect(gaps([1, 2, 4], { fromFirst: false })).toEqual({ 4: { above: 5 } });
  });

  it('counts the numbers a volume covers as there', () => {
    const volume = {
      id: 5,
      recognizedNumber: 1,
      editionVolume: true,
      editionStart: 2,
      editionEnd: 4,
    };
    const last = { id: 6, recognizedNumber: 5 };
    expect(findChapterGaps([volume, last], [5, 6]).get(6)).toBeUndefined();
  });
});
