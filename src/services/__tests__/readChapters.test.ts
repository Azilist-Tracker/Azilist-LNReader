import { MMKVStorage } from '@utils/mmkv/mmkv';
import type { ChapterInfo, NovelInfo } from '@database/types';
import {
  afterChapterRead,
  afterMarkedRead,
  deletePendingChapters,
} from '../readChapters';

const mockSettings = jest.fn();
const mockGetChapterNumbers = jest.fn();
const mockDeleteChapters = jest.fn();
const mockGetChaptersAfter = jest.fn();
const mockEnqueue = jest.fn();
const mockMarkedRead = jest.fn();

jest.mock('@hooks/persisted/useSettings', () => ({
  getMMKVAppSettings: () => mockSettings(),
}));
jest.mock('@database/queries/ChapterMarkQueries', () => ({
  getChapterNumbers: () => mockGetChapterNumbers(),
}));
jest.mock('@database/queries/ChapterQueries', () => ({
  deleteChapters: (...args: unknown[]) => mockDeleteChapters(...args),
  getChaptersAfter: (...args: unknown[]) => mockGetChaptersAfter(...args),
}));
jest.mock('@database/queries/NovelQueries', () => ({
  getNovelById: () => ({ id: 7, pluginId: 'site' }),
}));
jest.mock('@services/backgroundTasks', () => ({
  backgroundTasks: { enqueue: (...args: unknown[]) => mockEnqueue(...args) },
}));
jest.mock('@services/Trackers/trackSync', () => ({
  trackChaptersMarkedRead: (...args: unknown[]) => mockMarkedRead(...args),
}));

const novel = { id: 7, pluginId: 'site', name: 'Novel' } as NovelInfo;
const row = (id: number, number: number, changes = {}) => ({
  id,
  page: '1',
  recognizedNumber: number,
  isDownloaded: true,
  bookmark: false,
  hidden: false,
  duplicate: false,
  ...changes,
});
const chapter = (id: number, isDownloaded = true) =>
  ({ id, name: `C${id}`, isDownloaded, unread: true }) as ChapterInfo;

beforeEach(() => {
  jest.clearAllMocks();
  MMKVStorage.clearAll();
  mockMarkedRead.mockResolvedValue(undefined);
  mockDeleteChapters.mockResolvedValue(undefined);
  mockGetChapterNumbers.mockResolvedValue([
    row(1, 1),
    row(2, 2),
    row(3, 2, { duplicate: true }),
    row(4, 3, { bookmark: true }),
    row(5, 4),
  ]);
});

describe('deleting after reading', () => {
  const read = async (id: number, slots: number, more = {}) => {
    mockSettings.mockReturnValue({ deleteAfterReadSlots: slots, ...more });
    await afterChapterRead(novel, chapter(id), undefined);
  };

  it('waits for the reader to close, and takes the hidden copies', async () => {
    await read(2, 0);
    expect(mockDeleteChapters).not.toHaveBeenCalled();
    await deletePendingChapters();
    expect(mockDeleteChapters).toHaveBeenCalledWith('site', 7, [2, 3]);

    mockDeleteChapters.mockClear();
    await deletePendingChapters();
    expect(mockDeleteChapters).not.toHaveBeenCalled();
  });

  it('tries a file it could not delete again', async () => {
    await read(1, 0);
    mockDeleteChapters.mockRejectedValueOnce(new Error('busy'));
    await deletePendingChapters();
    mockDeleteChapters.mockClear();
    await deletePendingChapters();
    expect(mockDeleteChapters).toHaveBeenCalledWith('site', 7, [1]);
  });

  it('counts back over the chapters shown', async () => {
    await read(4, 2);
    await deletePendingChapters();
    expect(mockDeleteChapters).toHaveBeenCalledWith('site', 7, [1]);
  });

  it('keeps bookmarks unless allowed, and everything when off', async () => {
    await read(4, 0);
    await read(1, 3);
    await read(2, -1);
    await deletePendingChapters();
    expect(mockDeleteChapters).not.toHaveBeenCalled();

    await read(4, 0, { deleteBookmarked: true });
    await deletePendingChapters();
    expect(mockDeleteChapters).toHaveBeenCalledWith('site', 7, [4]);
  });
});

describe('downloading ahead', () => {
  beforeEach(() => mockSettings.mockReturnValue({ downloadAhead: 3 }));

  it('asks for the missing chapters while reading downloads', async () => {
    mockGetChaptersAfter.mockResolvedValue([
      chapter(2),
      chapter(3, false),
      { ...chapter(4, false), unread: false },
    ]);
    await afterChapterRead(novel, chapter(1), ['Group']);
    expect(mockGetChaptersAfter).toHaveBeenCalledWith(chapter(1), 3, ['Group']);
    expect(mockEnqueue.mock.calls[0][0].data.chapters).toEqual([
      { chapterId: 3, chapterName: 'C3' },
    ]);
  });

  it('does nothing when this chapter or the next is not downloaded', async () => {
    await afterChapterRead(novel, chapter(1, false), undefined);
    mockGetChaptersAfter.mockResolvedValue([chapter(2, false)]);
    await afterChapterRead(novel, chapter(1), undefined);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });
});

it('tells the trackers, and deletes only when asked to', async () => {
  mockSettings.mockReturnValue({});
  const isMarked = (id: number) => id <= 2;
  expect(await afterMarkedRead(7, isMarked)).toBe(false);
  expect(mockMarkedRead).toHaveBeenCalledWith(7, isMarked);
  expect(mockDeleteChapters).not.toHaveBeenCalled();

  mockSettings.mockReturnValue({ deleteAfterMarkedRead: true });
  expect(await afterMarkedRead(7, isMarked)).toBe(true);
  expect(mockDeleteChapters).toHaveBeenCalledWith('site', 7, [1, 2, 3]);
});
