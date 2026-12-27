import { MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import { linkLibraryToAzit } from '../linkLibrary';
import { getLink, moveLinks, saveLink } from '../trackLinks';
import {
  getReadingList,
  linkAddedNovel,
  startAdding,
  withoutLinked,
} from '../readingList';

const mockLibrary = jest.fn();
const mockFind = jest.fn();
const mockUnlink = jest.fn();
const mockLinkNovel = jest.fn();
const mockReadingList = jest.fn();

jest.mock('@utils/sleep', () => ({ sleep: jest.fn() }));
jest.mock('@database/queries/LibraryQueries', () => ({
  getLibraryNovelsFromDb: () => mockLibrary(),
}));
jest.mock('@hooks/persisted/useTracker', () => ({
  getTracker: () => ({ getReadingList: mockReadingList }),
}));
jest.mock('../trackSync', () => ({
  findInAzit: (...args: unknown[]) => mockFind(...args),
  unlinkNovel: (...args: unknown[]) => mockUnlink(...args),
  linkNovel: (...args: unknown[]) => mockLinkNovel(...args),
  syncNovel: jest.fn(async () => 4),
  isOffline: (error: Error) => error.message === 'offline',
}));

const link = (novelId: number, name: 'Azit' | 'AniList', id = novelId) =>
  saveLink(novelId, name, {
    id,
    title: '',
    coverImage: '',
    status: 'CURRENT',
    progress: 0,
    score: 0,
  });
const library = (...ids: number[]) =>
  mockLibrary.mockResolvedValue(ids.map(id => ({ id, name: `Novel ${id}` })));
const reading = (id: number) => ({
  id,
  title: `T${id}`,
  coverImage: '',
  progress: 1,
});

beforeEach(() => {
  jest.clearAllMocks();
  MMKVStorage.clearAll();
  setMMKVObject('TRACKERS', { Azit: { auth: { accessToken: 'a' } } });
  mockFind.mockReset();
  mockUnlink.mockResolvedValue(undefined);
});

describe('linking the library', () => {
  it('goes through the novels without an Azilist link and reports', async () => {
    library(1, 2, 3, 4);
    link(1, 'Azit');
    mockFind
      .mockResolvedValueOnce('linked')
      .mockResolvedValueOnce('missing')
      .mockRejectedValueOnce(new Error('500'));
    const setMeta = jest.fn();
    const report = await linkLibraryToAzit(
      { fromAniList: false, unlinkAniList: true },
      setMeta,
    );
    expect(mockFind.mock.calls).toEqual([[2], [3], [4]]);
    expect(report).toMatchObject({
      linked: 1,
      missing: [{ id: 3, name: 'Novel 3' }],
      failed: [{ id: 4, name: 'Novel 4' }],
    });
    // Only "Migrate from AniList" unlinks AniList.
    expect(mockUnlink).not.toHaveBeenCalled();
  });

  it('migrates from AniList, and unlinks only what got linked', async () => {
    library(1, 2, 3);
    link(1, 'AniList');
    link(2, 'AniList');
    mockFind.mockResolvedValueOnce('linked').mockResolvedValueOnce('missing');
    await linkLibraryToAzit(
      { fromAniList: true, unlinkAniList: true },
      jest.fn(),
    );
    expect(mockFind.mock.calls).toEqual([[1], [2]]);
    expect(mockUnlink.mock.calls).toEqual([[1, 'AniList']]);
  });

  it('stops when Azilist is off', async () => {
    library(1, 2, 3, 4, 5);
    mockFind.mockRejectedValue(new Error('offline'));
    await expect(
      linkLibraryToAzit(
        { fromAniList: false, unlinkAniList: false },
        jest.fn(),
      ),
    ).rejects.toThrow('offline');
    expect(mockFind).toHaveBeenCalledTimes(3);
  });
});

describe('the reading list', () => {
  it('is asked once, again on demand, and serves when the tracker is away', async () => {
    mockReadingList.mockResolvedValue([reading(1)]);
    await getReadingList('Azit');
    await getReadingList('Azit');
    expect(mockReadingList).toHaveBeenCalledTimes(1);
    await getReadingList('Azit', true);
    expect(mockReadingList).toHaveBeenCalledTimes(2);

    mockReadingList.mockRejectedValue(new Error('offline'));
    expect(await getReadingList('Azit', true)).toEqual({
      entries: [reading(1)],
      outdated: true,
    });
    await expect(getReadingList('AniList')).rejects.toThrow('offline');
  });

  it('leaves out what a library novel is linked to', async () => {
    library(1);
    link(1, 'Azit', 10);
    link(2, 'Azit', 20); // no longer in the library
    expect(
      await withoutLinked('Azit', [reading(10), reading(20), reading(30)]),
    ).toEqual([reading(20), reading(30)]);
  });

  it('links the novel added next, once', async () => {
    library(1, 2);
    await startAdding('Azit', reading(10));
    expect(await linkAddedNovel()).toBeUndefined();

    library(1, 2, 3);
    mockLinkNovel.mockResolvedValue({});
    expect(await linkAddedNovel()).toMatchObject({ novelId: 3, synced: 4 });
    expect(mockLinkNovel).toHaveBeenCalledWith(3, 'Azit', reading(10));
    library(1, 2, 3, 4);
    expect(await linkAddedNovel()).toBeUndefined();
  });
});

it('moves links to another source without replacing its own', () => {
  link(1, 'Azit', 10);
  link(1, 'AniList', 11);
  link(2, 'AniList', 99);
  moveLinks(1, 2);
  expect(getLink(2, 'Azit')?.id).toBe(10);
  expect(getLink(2, 'AniList')?.id).toBe(99);
  expect(getLink(1, 'Azit')).toBeUndefined();
});
