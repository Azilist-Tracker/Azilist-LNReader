import './mockDb';
import { setupTestDatabase, getTestDb } from './setup';
import { clearAllTables, insertTestChapter, insertTestNovel } from './testData';
import { novelSchema } from '@database/schema';
import { eq } from 'drizzle-orm';
import {
  getAllNovelChapters,
  getChapter,
  getChapterCount,
  getChaptersAfter,
  getFirstUnreadChapter,
  getNextChapter,
  getNovelChapters,
  getPrevChapter,
  getUpdatedOverviewFromDb,
  insertChapters,
  markAllChaptersUnread,
  markChapterRead,
} from '../ChapterQueries';
import {
  ensureRecognizedNumbers,
  getChapterNumbers,
  recognizeChapterNumber,
  setChapterEditions,
  setChaptersHidden,
  setDuplicateRule,
} from '../ChapterMarkQueries';
import { _restoreNovelsAndChapters } from '../NovelQueries';

const names = (chapters: { name: string }[]) => chapters.map(c => c.name);

const counts = async (novelId: number) => {
  const novel = await getTestDb()
    .drizzleDb.select()
    .from(novelSchema)
    .where(eq(novelSchema.id, novelId))
    .get();
  return [novel?.totalChapters, novel?.chaptersUnread];
};

const add = (
  novelId: number,
  chapters: { name: string; scanlator?: string; releaseTime?: string }[],
) =>
  insertChapters(
    novelId,
    chapters.map((c, i) => ({
      path: `/${i}/${c.name}/${c.scanlator ?? ''}`,
      ...c,
    })),
  );

jest.mock('@hooks/persisted/useSettings', () => ({
  getLibraryDefaultCategoryId: () => undefined,
}));

describe('chapter marks', () => {
  let novelId: number;

  beforeEach(async () => {
    const testDb = setupTestDatabase();
    clearAllTables(testDb);
    novelId = await insertTestNovel(testDb, { name: 'Kill the Sun' });
  });

  describe('chapter numbers', () => {
    it('reads the name first, then what the source gives', () => {
      expect(recognizeChapterNumber('N', 'Chapter 12.5 - End')).toBe(12.5);
      expect(recognizeChapterNumber('N', 'Prologue', 0)).toBe(0);
      expect(recognizeChapterNumber('N', 'Prologue')).toBe(-1);
    });

    it('sorts by number whatever the order of the source', async () => {
      await add(novelId, [
        { name: 'Chapter 10' },
        { name: 'Chapter 2' },
        { name: 'Chapter 2.5' },
        { name: 'Chapter 1' },
      ]);
      expect(names(await getNovelChapters(novelId, 'numberAsc'))).toEqual([
        'Chapter 1',
        'Chapter 2',
        'Chapter 2.5',
        'Chapter 10',
      ]);
      expect(names(await getNovelChapters(novelId, 'numberDesc'))[0]).toBe(
        'Chapter 10',
      );
    });

    it('reads the number of chapters saved before numbers were kept', async () => {
      const id = await insertTestChapter(getTestDb(), novelId, {
        name: 'Chapter 7',
        chapterNumber: 1,
      });
      await ensureRecognizedNumbers(novelId);
      expect((await getChapter(id))?.recognizedNumber).toBe(7);
    });

    it('follows the numbers for next, previous and the first unread chapter', async () => {
      await add(novelId, [
        { name: 'Chapter 3' },
        { name: 'Chapter 1' },
        { name: 'Chapter 2' },
      ]);
      const [first, second] = await getNovelChapters(novelId, 'numberAsc');
      const view = { byNumber: true, current: second };
      const next = await getNextChapter(novelId, second.position!, '1', view);
      const prev = await getPrevChapter(novelId, second.position!, '1', view);
      expect([prev?.name, next?.name]).toEqual(['Chapter 1', 'Chapter 3']);
      expect(
        names(await getChaptersAfter(first, 5, { byNumber: true })),
      ).toEqual(['Chapter 2', 'Chapter 3']);
      expect(
        getFirstUnreadChapter(novelId, [], '1', { byNumber: true })?.name,
      ).toBe('Chapter 1');
      expect(getFirstUnreadChapter(novelId, [], '1')?.name).toBe('Chapter 3');
    });
  });

  describe('hidden chapters', () => {
    it('leaves them out of the list, the counts and next/previous', async () => {
      await add(novelId, [
        { name: 'Chapter 1' },
        { name: 'Chapter 2' },
        { name: 'Chapter 3' },
      ]);
      const [one, two] = await getAllNovelChapters(novelId);
      await setChaptersHidden(novelId, [two.id], true);

      expect(names(await getNovelChapters(novelId))).toEqual([
        'Chapter 1',
        'Chapter 3',
      ]);
      expect(await getChapterCount(novelId)).toBe(2);
      expect(await counts(novelId)).toEqual([2, 2]);
      expect((await getNextChapter(novelId, one.position!, '1'))?.name).toBe(
        'Chapter 3',
      );
      expect(
        await getNovelChapters(novelId, undefined, [], '1', 10, {
          showHidden: true,
        }),
      ).toHaveLength(3);

      await setChaptersHidden(novelId, [two.id], false);
      expect(await counts(novelId)).toEqual([3, 3]);
    });

    it('stays out of the counts after chapters are read or marked unread', async () => {
      await add(novelId, [{ name: 'Chapter 1' }, { name: 'Chapter 2' }]);
      const [one, two] = await getAllNovelChapters(novelId);
      await setChaptersHidden(novelId, [two.id], true);
      await markChapterRead(one.id);
      expect(await counts(novelId)).toEqual([1, 0]);
      await markAllChaptersUnread(novelId);
      expect(await counts(novelId)).toEqual([1, 1]);
    });

    it('survives an update of the novel and a backup', async () => {
      const chapters = [{ name: 'Chapter 1' }, { name: 'Chapter 2' }];
      await add(novelId, chapters);
      const [one] = await getAllNovelChapters(novelId);
      await setChaptersHidden(novelId, [one.id], true);
      await add(novelId, chapters);
      const saved = await getAllNovelChapters(novelId);
      expect(saved.map(c => c.hidden)).toEqual([true, false]);

      const [{ mapping, error }] = await _restoreNovelsAndChapters([
        {
          id: 99,
          path: '/restored',
          pluginId: 'other',
          name: 'Restored',
          chapters: saved,
        },
      ]);
      expect(error).toBeUndefined();
      expect(await counts(mapping!.restoredNovelId)).toEqual([1, 1]);
    });
  });

  describe('duplicate chapters', () => {
    const copies = [
      { name: 'Chapter 1', scanlator: 'A', releaseTime: '2024-01-02' },
      { name: 'Chapter 1', scanlator: 'B', releaseTime: '2024-01-01' },
      { name: 'Chapter 1.5', scanlator: 'A', releaseTime: '2024-01-03' },
      { name: 'Prologue', scanlator: 'A' },
      { name: 'Afterword', scanlator: 'B' },
    ];
    const kept = async () =>
      (await getNovelChapters(novelId)).map(c => `${c.name} ${c.scanlator}`);

    it('keeps the first or the last uploaded copy of each number', async () => {
      await add(novelId, copies);
      await setDuplicateRule(novelId, { keep: 'first' });
      expect(await kept()).toEqual([
        'Chapter 1 B',
        'Chapter 1.5 A',
        'Prologue A',
        'Afterword B',
      ]);
      expect(await counts(novelId)).toEqual([4, 4]);

      await setDuplicateRule(novelId, { keep: 'last' });
      expect((await kept())[0]).toBe('Chapter 1 A');

      await setDuplicateRule(novelId, undefined);
      expect(await kept()).toHaveLength(5);
      expect(await counts(novelId)).toEqual([5, 5]);
    });

    it('never keeps a copy that is hidden or of an excluded group', async () => {
      await add(novelId, copies);
      const [, b] = await getAllNovelChapters(novelId);
      await setDuplicateRule(novelId, { keep: 'first' });
      await setChaptersHidden(novelId, [b.id], true);
      expect((await kept())[0]).toBe('Chapter 1 A');
      await setChaptersHidden(novelId, [b.id], false);
      await setDuplicateRule(novelId, {
        keep: 'first',
        excludedScanlators: ['B'],
      });
      const visible = await getNovelChapters(novelId, undefined, [], '1', 10, [
        'B',
      ]);
      expect(visible[0].scanlator).toBe('A');
    });

    it('leaves the chapters of an excluded group out of every count', async () => {
      await add(novelId, copies);
      const everything = await getAllNovelChapters(novelId);
      await setDuplicateRule(novelId, { excludedScanlators: ['B'] });
      expect(await kept()).toEqual([
        'Chapter 1 A',
        'Chapter 1.5 A',
        'Prologue A',
      ]);
      expect(await counts(novelId)).toEqual([3, 3]);

      // One added later is left out too.
      await insertChapters(novelId, [
        ...everything.map(({ path, name, scanlator }) => ({
          path,
          name,
          scanlator: scanlator ?? undefined,
        })),
        { path: '/later', name: 'Chapter 2', scanlator: 'B' },
      ]);
      expect(await counts(novelId)).toEqual([3, 3]);

      await setDuplicateRule(novelId, undefined);
      expect(await counts(novelId)).toEqual([6, 6]);
    });

    it('hides a copy added later, there and in the updates', async () => {
      await add(novelId, [{ name: 'Chapter 1' }]);
      await setDuplicateRule(novelId, { keep: 'first' });
      await insertChapters(
        novelId,
        [
          { path: '/0/Chapter 1/', name: 'Chapter 1' },
          { path: '/copy', name: 'Chapter 1' },
          { path: '/new', name: 'Chapter 2' },
        ],
        { touchUpdatedTime: true },
      );
      expect(names(await getNovelChapters(novelId))).toEqual([
        'Chapter 1',
        'Chapter 2',
      ]);
      const [update] = await getUpdatedOverviewFromDb();
      expect(update.updatesPerDay).toBe(1);
    });

    it('goes from a hidden copy to the next number', async () => {
      await add(novelId, [
        { name: 'Chapter 1', scanlator: 'A', releaseTime: '2024-01-02' },
        { name: 'Chapter 1', scanlator: 'B', releaseTime: '2024-01-01' },
        { name: 'Chapter 2', scanlator: 'A' },
      ]);
      await setDuplicateRule(novelId, { keep: 'first' });
      const [copy] = await getAllNovelChapters(novelId);
      expect(copy.duplicate).toBe(true);
      const next = await getNextChapter(novelId, copy.position!, '1', {
        current: copy,
      });
      expect(next?.name).toBe('Chapter 2');
    });

    it('keeps chapters that restart at 1 in another page', async () => {
      await insertChapters(novelId, [
        { path: '/a', name: 'Chapter 1', page: 'Volume 1' },
        { path: '/b', name: 'Chapter 1', page: 'Volume 2' },
      ]);
      await setDuplicateRule(novelId, { keep: 'first' });
      expect(await counts(novelId)).toEqual([2, 2]);
    });
  });

  it('counts a chapter as what its edition says', async () => {
    await add(novelId, [{ name: 'Chapter 1' }, { name: 'Chapter 2' }]);
    const [one, two] = await getAllNovelChapters(novelId);
    await setChapterEditions([
      { chapterId: one.id, edition: { isVolume: true, start: 5, end: 8 } },
    ]);
    expect(names(await getNovelChapters(novelId, 'numberAsc'))).toEqual([
      'Chapter 2',
      'Chapter 1',
    ]);
    const rows = await getChapterNumbers(novelId);
    expect(rows.find(row => row.id === one.id)).toMatchObject({
      editionVolume: true,
      editionStart: 5,
      editionEnd: 8,
      recognizedNumber: 1,
    });
    await setChapterEditions([{ chapterId: one.id }, { chapterId: two.id }]);
    expect((await getChapter(one.id))?.editionStart).toBeNull();
  });
});
