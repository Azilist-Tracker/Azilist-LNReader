import { MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import { showToast } from '@utils/showToast';
import { NovelStatus } from '@plugins/types';
import { AzitError } from '../azit';
import { forgetMissing } from '../azitSync';
import type { TrackerName, UserListEntry } from '../index';
import {
  getLink,
  noteReadingPage,
  saveLink,
  trackSettings,
} from '../trackLinks';
import {
  editEntry,
  findInAzit,
  flushAllWaiting,
  getChaptersReadElsewhere,
  getLastReadNumber,
  getWaiting,
  isOffline,
  linkNovel,
  statusAfterChapterEdit,
  statusAfterReading,
  syncNovel,
  trackChapterRead,
  trackChaptersMarkedRead,
  unlinkNovel,
} from '../trackSync';

const mockGetNovelById = jest.fn();
const mockGetChapterNumbers = jest.fn();
const mockMarkChaptersRead = jest.fn();
const mockDeleteChapters = jest.fn();
const mockLookup = jest.fn();
const mockLibrary = jest.fn();
const mockSettings = jest.fn();
const mockTrackers: Record<string, any> = {};

jest.mock('@utils/showToast', () => ({ showToast: jest.fn() }));
jest.mock('@database/queries/NovelQueries', () => ({
  getNovelById: (...args: unknown[]) => mockGetNovelById(...args),
}));
jest.mock('@database/queries/ChapterMarkQueries', () => ({
  getChapterNumbers: (...args: unknown[]) => mockGetChapterNumbers(...args),
}));
jest.mock('@database/queries/ChapterQueries', () => ({
  markChaptersRead: (...args: unknown[]) => mockMarkChaptersRead(...args),
  deleteChapters: (...args: unknown[]) => mockDeleteChapters(...args),
}));
jest.mock('@hooks/persisted/useSettings', () => ({
  getMMKVAppSettings: () => mockSettings(),
}));
jest.mock('@hooks/persisted/useTracker', () => ({
  getTracker: (name: string) => mockTrackers[name],
}));
jest.mock('@services/plugin/fetch', () => ({
  resolveUrl: (_plugin: string, path: string) => `https://site.test${path}`,
}));
jest.mock('@plugins/pluginManager', () => ({
  getPlugin: () => ({ name: 'Site' }),
}));
jest.mock('../azit', () => ({
  ...jest.requireActual('../azit'),
  lookupInAzit: (...args: unknown[]) => mockLookup(...args),
  readLibrary: (...args: unknown[]) => mockLibrary(...args),
}));

const NOVEL = 7;
const offline = () => new TypeError('Network request failed');

const entry = (changes: Partial<UserListEntry> = {}): UserListEntry => ({
  status: 'CURRENT',
  progress: 0,
  score: 0,
  ...changes,
});
const link = (name: TrackerName, changes: Partial<UserListEntry> = {}) =>
  saveLink(NOVEL, name, {
    ...entry(changes),
    id: 42,
    title: 'Novel',
    coverImage: '',
  });
const logIn = (...names: TrackerName[]) =>
  setMMKVObject(
    'TRACKERS',
    Object.fromEntries(
      names.map(name => [
        name,
        {
          name,
          auth: { accessToken: 'token', meta: { server: 'http://azit.test' } },
        },
      ]),
    ),
  );
const chapters = (numbers: number[], read = 0) =>
  numbers.map((recognizedNumber, index) => ({
    id: index + 1,
    unread: index >= read,
    isDownloaded: true,
    bookmark: false,
    recognizedNumber,
  }));
/** What the trackers were sent, whatever their context. */
const sentTo = (name: TrackerName) =>
  name === 'Azit'
    ? mockTrackers.Azit.updateMany.mock.calls.flatMap(
        ([updates]: [{ payload: unknown }[]]) =>
          updates.map(({ payload }) => payload),
      )
    : mockTrackers[name].updateUserListEntry.mock.calls.map(
        ([, payload]: [unknown, unknown]) => payload,
      );
/** What Azilist says of the novel when its library is read. */
const inAzit = (progress: number, status = 'current') =>
  mockLibrary.mockResolvedValue({
    entries: [
      { media_id: 42, title: 'Novel', status, progress: { chapter: progress } },
    ],
    ids: [42],
    asOf: '2026-01-01T00:00:00Z',
  });

beforeEach(() => {
  jest.clearAllMocks();
  MMKVStorage.clearAll();
  mockGetNovelById.mockReturnValue({
    id: NOVEL,
    pluginId: 'site',
    path: '/novel',
    name: 'Novel',
    status: NovelStatus.Ongoing,
  });
  mockGetChapterNumbers.mockResolvedValue(chapters([1, 2, 3]));
  mockMarkChaptersRead.mockResolvedValue(undefined);
  mockDeleteChapters.mockResolvedValue(undefined);
  mockLookup.mockResolvedValue(null);
  forgetMissing();
  inAzit(0);
  mockSettings.mockReturnValue({});
  for (const name of ['AniList', 'Kitsu']) {
    mockTrackers[name] = {
      getUserListEntry: jest.fn().mockResolvedValue(entry()),
      updateUserListEntry: jest.fn(async (_id, payload) => payload),
    };
  }
  mockTrackers.Azit = {
    getUserListEntry: jest.fn().mockResolvedValue(entry()),
    updateMany: jest.fn(async (updates: any[]) =>
      updates.map(({ payload }) => ({ ...entry(), ...payload })),
    ),
    removeEntry: jest.fn().mockResolvedValue(undefined),
  };
});

describe('a chapter read', () => {
  it('goes to every linked tracker that is behind', async () => {
    logIn('Azit', 'AniList', 'Kitsu');
    link('Azit', { progress: 4 });
    link('AniList', { progress: 4 });
    link('Kitsu', { progress: 9 });

    await trackChapterRead(NOVEL, 5);
    await flushAllWaiting();

    expect(sentTo('Azit')).toEqual([{ progress: 5, status: 'CURRENT' }]);
    expect(getLink(NOVEL, 'AniList')?.progress).toBe(5);
    expect(mockTrackers.Kitsu.updateUserListEntry).not.toHaveBeenCalled();
  });

  it('gives Azilist the page of the chapter and never lowers its progress', async () => {
    logIn('Azit');
    link('Azit');
    noteReadingPage(NOVEL, '/novel/5');

    await trackChapterRead(NOVEL, 5);

    await flushAllWaiting();
    expect(mockTrackers.Azit.updateMany.mock.calls[0][0][0].context).toEqual({
      title: 'Novel',
      chapterUrl: 'https://site.test/novel/5',
      novelUrl: 'https://site.test/novel',
      siteName: 'Site',
      onlyForward: true,
      madeAt: expect.any(Number),
    });
  });

  it('keeps the score, and leaves an entry further ahead alone', async () => {
    logIn('AniList');
    link('AniList');
    mockTrackers.AniList.getUserListEntry.mockResolvedValue(
      entry({ progress: 3, score: 80 }),
    );
    await trackChapterRead(NOVEL, 5.5);
    expect(sentTo('AniList')).toEqual([
      { progress: 5, status: 'CURRENT', score: 80 },
    ]);

    mockTrackers.AniList.updateUserListEntry.mockClear();
    mockTrackers.AniList.getUserListEntry.mockResolvedValue(
      entry({ progress: 20 }),
    );
    await trackChapterRead(NOVEL, 6);
    expect(mockTrackers.AniList.updateUserListEntry).not.toHaveBeenCalled();
    expect(getLink(NOVEL, 'AniList')?.progress).toBe(20);
  });

  it('completes the entry with the last chapter of a finished novel', async () => {
    logIn('Azit');
    link('Azit', { progress: 2 });
    mockGetNovelById.mockReturnValue({
      ...mockGetNovelById(),
      status: NovelStatus.Completed,
    });

    await trackChapterRead(NOVEL, 3);
    await flushAllWaiting();

    expect(sentTo('Azit')[0]).toMatchObject({
      progress: 3,
      status: 'COMPLETED',
      finishedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it('links a novel Azilist already has, and only that one', async () => {
    logIn('Azit');
    mockLookup.mockResolvedValueOnce({
      media_id: 9,
      title: 'In Azilist',
      in_library: true,
      status: 'current',
      progress: { chapter: 1 },
    });
    await trackChapterRead(NOVEL, 2);
    expect(getLink(NOVEL, 'Azit')).toMatchObject({ id: 9, progress: 2 });

    await unlinkNovel(NOVEL, 'Azit');
    mockLookup.mockResolvedValueOnce({ media_id: 9, in_library: false });
    await trackChapterRead(NOVEL, 3);
    expect(getLink(NOVEL, 'Azit')).toBeUndefined();

    trackSettings.autoLinkAzit.set(false);
    mockLookup.mockClear();
    await trackChapterRead(NOVEL, 4);
    expect(mockLookup).not.toHaveBeenCalled();
  });
});

describe('a tracker that is away', () => {
  beforeEach(() => {
    logIn('Azit', 'AniList');
    link('Azit');
    link('AniList');
    trackSettings.autoLinkAzit.set(false);
  });

  it('keeps the furthest chapter without holding the others back', async () => {
    mockTrackers.Azit.updateMany.mockRejectedValue(offline());
    await trackChapterRead(NOVEL, 5);
    await trackChapterRead(NOVEL, 6);
    await trackChapterRead(NOVEL, 2);
    await flushAllWaiting();

    expect(getWaiting()).toEqual([
      expect.objectContaining({
        trackerName: 'Azit',
        payload: { progress: 6, status: 'CURRENT' },
        error: 'Network request failed',
      }),
    ]);
    expect(getLink(NOVEL, 'AniList')?.progress).toBeGreaterThan(0);
    // A tracker that can't be reached says nothing.
    expect(showToast).not.toHaveBeenCalled();
  });

  it('waits when only what stands before the tracker answers', async () => {
    link('Azit');
    mockTrackers.Azit.updateMany.mockRejectedValue(
      new AzitError('Bad gateway', 502),
    );
    await trackChapterRead(NOVEL, 5);
    await flushAllWaiting();
    expect(getWaiting()).toMatchObject([
      { error: 'Bad gateway', failedAt: expect.any(Number) },
    ]);
  });

  it('is sent everything once it answers', async () => {
    mockTrackers.Azit.updateMany.mockRejectedValueOnce(offline());
    await trackChapterRead(NOVEL, 5);
    expect(await flushAllWaiting()).toBe(0);

    expect(await flushAllWaiting()).toBe(1);
    expect(getWaiting()).toEqual([]);
    expect(getLink(NOVEL, 'Azit')?.progress).toBe(5);
    expect(mockTrackers.Azit.updateMany.mock.calls[1][0]).toEqual([
      {
        id: '42',
        payload: { progress: 5, status: 'CURRENT' },
        context: expect.objectContaining({ title: 'Novel', onlyForward: true }),
      },
    ]);
  });

  it('keeps only what it refuses, and says why', async () => {
    mockTrackers.Azit.updateMany.mockResolvedValue([
      new AzitError('Paused', 423),
    ]);
    await trackChapterRead(NOVEL, 5);
    await flushAllWaiting();
    expect(showToast).toHaveBeenCalledWith('Azilist: Paused');

    mockTrackers.Azit.updateMany.mockResolvedValue([
      new AzitError('Still paused', 423),
    ]);
    expect(await flushAllWaiting()).toBe(0);
    expect(getWaiting()[0].error).toBe('Still paused');
  });

  it('forgets what waits for a novel that was unlinked', async () => {
    await trackChapterRead(NOVEL, 5);
    await unlinkNovel(NOVEL, 'Azit', true);

    expect(mockTrackers.Azit.removeEntry).toHaveBeenCalled();
    expect(getWaiting()).toEqual([]);
  });

  it('gets the updates the first versions kept', async () => {
    setMMKVObject('AZIT_QUEUE', [
      { mediaId: 42, title: 'Novel', payload: { progress: 8 }, at: 1 },
      { mediaId: 99, title: 'Gone', payload: { progress: 1 }, at: 1 },
    ]);
    expect(await flushAllWaiting()).toBe(1);
    expect(getLink(NOVEL, 'Azit')?.progress).toBe(8);
    expect(getWaiting()).toEqual([]);
  });
});

describe('an entry changed by hand', () => {
  it('sends the rest of the entry as it is', async () => {
    logIn('AniList');
    link('AniList');
    mockTrackers.AniList.getUserListEntry.mockResolvedValue(
      entry({ progress: 12, score: 70 }),
    );

    await editEntry(NOVEL, 'AniList', { status: 'PAUSED' });

    // A status alone used to put the progress back to 0.
    expect(sentTo('AniList')).toEqual([
      { status: 'PAUSED', progress: 12, score: 70 },
    ]);
  });

  it('can go down, and then the entry is no longer completed', async () => {
    logIn('Azit');
    link('Azit', { status: 'COMPLETED', progress: 10, totalChapters: 10 });

    await editEntry(NOVEL, 'Azit', { progress: 4 });
    await flushAllWaiting();

    expect(sentTo('Azit')).toEqual([{ progress: 4, status: 'CURRENT' }]);
    expect(
      mockTrackers.Azit.updateMany.mock.calls[0][0][0].context,
    ).toMatchObject({ onlyForward: false });
  });

  it('waits when the tracker is away, and throws when it refuses', async () => {
    logIn('Kitsu');
    link('Kitsu', { progress: 3 });
    mockTrackers.Kitsu.updateUserListEntry.mockRejectedValueOnce(offline());
    await editEntry(NOVEL, 'Kitsu', { score: 90 });
    expect(getLink(NOVEL, 'Kitsu')?.score).toBe(90);
    expect(getWaiting()).toHaveLength(1);

    // The chapter read next takes the score with it.
    await trackChapterRead(NOVEL, 4);
    expect(sentTo('Kitsu').at(-1)).toEqual({
      score: 90,
      progress: 4,
      status: 'CURRENT',
    });
    expect(getWaiting()).toEqual([]);

    mockTrackers.Kitsu.updateUserListEntry.mockRejectedValueOnce(
      new AzitError('Gone', 404),
    );
    await expect(editEntry(NOVEL, 'Kitsu', { score: 50 })).rejects.toThrow(
      'Gone',
    );
    expect(getLink(NOVEL, 'Kitsu')?.score).toBe(90);
  });

  it('is kept for Azilist, shown at once, and says when it is refused', async () => {
    logIn('Azit');
    link('Azit', { progress: 3 });
    mockTrackers.Azit.updateMany.mockResolvedValueOnce([
      new AzitError('Gone', 404),
    ]);
    await editEntry(NOVEL, 'Azit', { score: 90 });
    expect(getLink(NOVEL, 'Azit')?.score).toBe(90);
    expect(showToast).not.toHaveBeenCalled();

    await flushAllWaiting();
    expect(showToast).toHaveBeenCalledWith('Azilist: Gone');
    expect(getWaiting()).toMatchObject([{ error: 'Gone' }]);
  });
});

describe('opening a novel', () => {
  beforeEach(() => {
    logIn('Azit');
    link('Azit');
  });

  it('marks the chapters read elsewhere', async () => {
    inAzit(2);
    expect(await syncNovel(NOVEL)).toBe(2);
    expect(mockMarkChaptersRead).toHaveBeenCalledWith([1, 2]);
    expect(mockDeleteChapters).not.toHaveBeenCalled();
    expect(getWaiting()).toEqual([]);
  });

  it('deletes their downloads only when both settings ask for it', async () => {
    inAzit(2);
    mockSettings.mockReturnValue({
      deleteAfterMarkedRead: true,
      deleteAfterAutoMarkedRead: true,
    });
    mockGetChapterNumbers.mockResolvedValue([
      { ...chapters([1])[0], bookmark: true },
      ...chapters([1, 2]).slice(1),
    ]);
    await syncNovel(NOVEL);
    expect(mockDeleteChapters).toHaveBeenCalledWith('site', NOVEL, [2]);
  });

  it('sends the chapters the tracker is missing', async () => {
    mockGetChapterNumbers.mockResolvedValue(chapters([1, 2, 3], 2));
    expect(await syncNovel(NOVEL)).toBe(0);
    await flushAllWaiting();
    expect(sentTo('Azit')).toEqual([{ progress: 2, status: 'CURRENT' }]);
  });

  it('leaves the chapters alone once they were set back by hand', async () => {
    link('Azit', { progress: 3 });
    inAzit(3);
    mockGetChapterNumbers.mockResolvedValue(chapters([1, 2, 3, 4], 3));
    await editEntry(NOVEL, 'Azit', { progress: 1 });
    await flushAllWaiting();
    inAzit(1);
    MMKVStorage.remove('AZIT_LIBRARY_Azit');
    await syncNovel(NOVEL);
    expect(getWaiting()).toEqual([]);
    expect(getLink(NOVEL, 'Azit')?.progress).toBe(1);

    // Reading on counts again.
    await trackChapterRead(NOVEL, 2);
    expect(getWaiting()).toMatchObject([{ payload: { progress: 2 } }]);
  });

  it('changes nothing for a planned entry, when turned off, or offline', async () => {
    inAzit(2, 'planning');
    expect(await syncNovel(NOVEL)).toBe(0);

    inAzit(2);
    trackSettings.syncFromTrackers.set(false);
    expect(await syncNovel(NOVEL)).toBe(0);
    trackSettings.syncFromTrackers.set(true);

    mockLibrary.mockRejectedValue(offline());
    MMKVStorage.remove('AZIT_LIBRARY_Azit');
    expect(await syncNovel(NOVEL)).toBe(0);
    expect(mockMarkChaptersRead).not.toHaveBeenCalled();
  });
});

describe('chapters marked read by hand', () => {
  it('send the furthest one, unless turned off', async () => {
    logIn('Azit');
    link('Azit');
    await trackChaptersMarkedRead(NOVEL, [1, 2]);
    await flushAllWaiting();
    expect(sentTo('Azit')).toEqual([{ progress: 2, status: 'CURRENT' }]);

    trackSettings.updateOnMarkRead.set(false);
    await trackChaptersMarkedRead(NOVEL, [3]);
    await flushAllWaiting();
    expect(sentTo('Azit')).toHaveLength(1);
  });
});

it('looks a novel up by its AniList id and its page', async () => {
  logIn('Azit', 'AniList');
  link('AniList');
  expect(await findInAzit(NOVEL)).toBe('missing');
  expect(mockLookup.mock.calls[0][1]).toEqual({
    title: 'Novel',
    anilist_id: 42,
    url: 'https://site.test/novel',
    home_url: 'https://site.test/novel',
  });
});

it('reads up to the number given, in the order of the source', () => {
  const ids = (numbers: number[], progress: number) =>
    getChaptersReadElsewhere(chapters(numbers), progress).map(({ id }) => id);
  expect(ids([0, 1, 2, 3], 2)).toEqual([1, 2, 3]);
  // A prologue waits for chapter 1.
  expect(ids([0, 1], 0)).toEqual([]);
  expect(ids([1, -1, 1.5, 2], 2)).toEqual([1, 3, 4]);
  // A second volume that starts at 1 again is not read.
  expect(ids([1, 2, 1, 2], 2)).toEqual([1, 2]);
});

it('stops the chapters read here at the first gap', () => {
  expect(getLastReadNumber(chapters([1, 2, 3], 2))).toBe(2);
  expect(getLastReadNumber(chapters([1, 2, 3], 3))).toBe(3);
  expect(getLastReadNumber(chapters([1, 2, 3]))).toBe(0);
  const [first, second, third] = chapters([1, 2, 3], 3);
  expect(getLastReadNumber([third, { ...second, unread: true }, first])).toBe(
    1,
  );
});

it('gives the status that goes with the chapters', () => {
  expect(statusAfterReading(entry({ status: 'PLANNING' }), 1)).toBe('CURRENT');
  expect(statusAfterReading(entry({ status: 'REPEATING' }), 1)).toBe(
    'REPEATING',
  );
  expect(statusAfterReading(entry({ totalChapters: 9 }), 9)).toBe('COMPLETED');
  expect(statusAfterReading(entry(), 9, 9)).toBe('COMPLETED');

  const completed = entry({ status: 'COMPLETED', totalChapters: 9 });
  expect(statusAfterChapterEdit(completed, 9)).toBe('COMPLETED');
  expect(statusAfterChapterEdit(completed, 3)).toBe('CURRENT');
  expect(statusAfterChapterEdit(completed, 0)).toBe('PLANNING');
  expect(statusAfterChapterEdit(entry({ status: 'PAUSED' }), 3)).toBe('PAUSED');
});

it('tells a tracker that is away from one that refuses', () => {
  expect(isOffline(new AzitError('x', 503))).toBe(true);
  expect(isOffline(new Error('MyAnimeList answered 504'))).toBe(true);
  expect(isOffline(new AzitError('x', 500))).toBe(false);
  expect(isOffline(new Error('Chapter 5021 is invalid'))).toBe(false);
});

it('drops what waited for the title a novel was linked to before', async () => {
  logIn('Azit');
  link('Azit');
  await trackChapterRead(NOVEL, 5);
  expect(getWaiting()).toHaveLength(1);

  mockTrackers.Azit.getUserListEntry.mockResolvedValue(entry());
  await linkNovel(NOVEL, 'Azit', {
    id: 43,
    title: 'Another',
    coverImage: '',
    libraryStatus: null,
  });
  expect(getWaiting()).toHaveLength(0);
  expect(getLink(NOVEL, 'Azit')).toMatchObject({ id: 43, title: 'Another' });
  expect(getLink(NOVEL, 'Azit')).not.toHaveProperty('libraryStatus');
});
