import {
  countMissingChapters,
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
