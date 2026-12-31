/**
 * The waiting list of the Azilist sites, with the real tracker code and a
 * made-up site that answers as the real one does.
 */
import { MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import { showToast } from '@utils/showToast';
import {
  onReaderLeft,
  readSite,
  retrySites,
  sendToSites,
  syncSites,
} from '../azitSync';
import { getAzitItems, getParts, setLibraryState } from '../azitWaiting';
import { getLink, noteReadingPage, saveLink } from '../trackLinks';
import {
  editEntry,
  findManyInAzit,
  getWaiting,
  refreshLink,
  trackChapterRead,
} from '../trackSync';
import { keepWaiting } from '../waitingUpdates';

jest.mock('@utils/showToast', () => ({ showToast: jest.fn() }));
jest.mock('@database/queries/NovelQueries', () => ({
  getNovelById: (id: number) => ({
    id,
    pluginId: 'site',
    path: `/novel/${id}`,
    name: `Novel ${id}`,
  }),
}));
jest.mock('@database/queries/ChapterMarkQueries', () => ({
  getChapterNumbers: async () => [],
}));
jest.mock('@database/queries/ChapterQueries', () => ({
  markChaptersRead: jest.fn(),
  deleteChapters: jest.fn(),
}));
jest.mock('@hooks/persisted/useSettings', () => ({
  getMMKVAppSettings: () => ({}),
}));
jest.mock('@hooks/persisted/useTracker', () => ({
  getTracker: () => jest.requireActual('../azit').azitTracker,
}));
jest.mock('@services/plugin/fetch', () => ({
  resolveUrl: (_plugin: string, path: string) => `https://site.test${path}`,
}));
jest.mock('@plugins/pluginManager', () => ({
  getPlugin: () => ({ name: 'Site' }),
}));

type Request = { method: string; path: string; body: any };
type Handler = (request: Request) => unknown;

let requests: Request[];
/** Answers in place of the site when it returns something. */
let intercept: Handler | undefined;
let library: any;

const START = Date.UTC(2026, 0, 1);
const iso = (at: number) => new Date(at).toISOString();
const refusal = (status: number) => ({ refused: status });
const entry = (id: number, chapter: number, more: object = {}) => ({
  media_id: id,
  title: `Title ${id}`,
  in_library: true,
  status: 'current',
  progress: { chapter },
  ...more,
});
/** The site takes every change, and says what it was told. */
const answer: Handler = ({ method, path, body }) => {
  if (method === 'POST' && path === '/entries') {
    return {
      results: body.changes.map((change: any) => ({
        ok: true,
        entry: entry(change.media_id, change.chapter ?? 0, {
          status: change.status ?? 'current',
          score: change.score ?? null,
        }),
      })),
    };
  }
  if (path === '/media/lookup') {
    return { results: body.titles.map(() => null) };
  }
  return path.startsWith('/entries?') ? library : refusal(404);
};
const fakeFetch = async (address: string, init: any) => {
  const request = {
    method: init.method,
    path: address.replace('http://azit.test/api/v1', ''),
    body: init.body && JSON.parse(init.body),
  };
  requests.push(request);
  const body: any = (await intercept?.(request)) ?? answer(request);
  const status = body.refused ?? 200;
  return { ok: status < 400, status, json: async () => body };
};
const link = (novelId: number, changes: object = {}) =>
  saveLink(novelId, 'Azit', {
    id: novelId * 10,
    title: '',
    coverImage: '',
    status: 'CURRENT',
    progress: 0,
    score: 0,
    ...changes,
  });
const lists = () =>
  requests
    .filter(({ method, path }) => method === 'POST' && path === '/entries')
    .map(({ body }) => body.changes);
const offline = () => {
  throw new TypeError('Network request failed');
};
const later = (ms: number) => jest.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: START });
  MMKVStorage.clearAll();
  requests = [];
  intercept = undefined;
  library = { entries: [], next: null, as_of: iso(START), media_ids: null };
  jest.spyOn(global, 'fetch').mockImplementation(fakeFetch as any);
  setMMKVObject('TRACKERS', {
    Azit: {
      name: 'Azit',
      auth: { accessToken: 'token', meta: { server: 'http://azit.test' } },
    },
  });
  [1, 2, 3].forEach(id => link(id));
});
afterEach(async () => {
  await sendToSites();
  jest.useRealTimers();
});

describe('what waits', () => {
  it('is one item per series, sent in one request half a minute after the last change', async () => {
    noteReadingPage(1, '/novel/1/5');
    await trackChapterRead(1, 4);
    await later(20_000);
    await trackChapterRead(1, 5);
    await editEntry(2, 'Azit', { score: 80 });
    expect(getWaiting()).toHaveLength(2);
    await later(29_000);
    expect(requests).toEqual([]);

    await later(1_000);
    expect(requests).toHaveLength(1);
    expect(lists()).toEqual([
      [
        expect.objectContaining({
          media_id: 10,
          chapter: 5,
          status: 'current',
          only_forward: true,
          made_at: iso(START + 20_000),
          url: 'https://site.test/novel/1/5',
        }),
        expect.objectContaining({
          media_id: 20,
          score: 80,
          only_forward: false,
          made_at: iso(START + 20_000),
        }),
      ],
    ]);
    expect(getWaiting()).toEqual([]);
    // Nothing to say: it did not have to wait for the site.
    expect(showToast).not.toHaveBeenCalled();
  });

  it('goes when the reader is left, with the chapter noted just after', async () => {
    await trackChapterRead(1, 4);
    onReaderLeft();
    await trackChapterRead(1, 5);
    await later(500);
    expect(lists()).toEqual([[expect.objectContaining({ chapter: 5 })]]);
  });

  it('is shown at once', async () => {
    await trackChapterRead(1, 4);
    await editEntry(1, 'Azit', { score: 70 });
    expect(getLink(1, 'Azit')).toMatchObject({ progress: 4, score: 70 });
  });

  it('gives each change its own time, and only chapters read go only forward', async () => {
    await editEntry(1, 'Azit', { score: 50, status: 'PAUSED' });
    await later(1000);
    await editEntry(1, 'Azit', { progress: 3 });
    await later(1000);
    await trackChapterRead(1, 4);
    await later(1000);
    await editEntry(1, 'Azit', { score: 60 });
    await sendToSites();

    const [changes] = lists();
    expect(
      changes.map(({ chapter, status, score, only_forward, made_at }: any) => ({
        chapter,
        status,
        score,
        only_forward,
        made_at,
      })),
    ).toEqual([
      { chapter: 3, only_forward: false, made_at: iso(START + 1000) },
      {
        chapter: 4,
        status: 'current',
        only_forward: true,
        made_at: iso(START + 2000),
      },
      { score: 60, only_forward: false, made_at: iso(START + 3000) },
    ]);
  });

  it('forgets the chapters read before the progress was set back by hand', async () => {
    await trackChapterRead(1, 12);
    await editEntry(1, 'Azit', { progress: 5 });
    await sendToSites();
    const [changes] = lists();
    expect(changes.filter((change: any) => 'chapter' in change)).toEqual([
      expect.objectContaining({ chapter: 5, only_forward: false }),
    ]);
    expect(getLink(1, 'Azit')?.progress).toBe(5);
  });

  it('is sent by 500 at most', async () => {
    const ids = Array.from({ length: 501 }, (_, index) => index + 1);
    for (const id of ids) {
      link(id);
      await editEntry(id, 'Azit', { score: 50 });
    }
    expect(await sendToSites()).toBe(501);
    expect(lists().map(changes => changes.length)).toEqual([500, 1]);
  });
});

describe('the answer', () => {
  it('leaves only what was refused, and says it once', async () => {
    intercept = ({ body }) => ({
      results: body.changes.map(({ media_id, chapter }: any) =>
        media_id === 10
          ? { ok: false, error: 'No', status: 409 }
          : { ok: true, entry: entry(media_id, chapter) },
      ),
    });
    await trackChapterRead(1, 4);
    await trackChapterRead(2, 4);
    expect(await sendToSites()).toBe(1);
    await sendToSites();
    expect(getWaiting()).toMatchObject([{ novelId: 1, error: 'No' }]);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith('Azilist: No');

    // It answered: there is nothing to try again every minute.
    requests = [];
    await retrySites();
    expect(requests).toEqual([]);
  });

  it('finds the one change that makes a site refuse the whole list', async () => {
    intercept = ({ path, body }) =>
      path === '/entries' &&
      body.changes.some(({ media_id }: any) => media_id === 20)
        ? refusal(422)
        : undefined;
    for (const id of [1, 2, 3]) {
      await trackChapterRead(id, 4);
    }
    expect(await sendToSites()).toBe(2);
    expect(getWaiting()).toMatchObject([{ novelId: 2 }]);
  });

  it('goes on when one change breaks the site, but not when the site is broken', async () => {
    let isBroken = (id: number): boolean => id === 20;
    intercept = ({ body }) =>
      body?.changes.some(({ media_id }: any) => isBroken(media_id))
        ? refusal(500)
        : undefined;
    for (const id of [1, 2, 3]) {
      await trackChapterRead(id, 4);
    }
    expect(await sendToSites()).toBe(2);
    expect(getWaiting()).toMatchObject([{ novelId: 2 }]);

    isBroken = () => true;
    for (let id = 1; id <= 64; id++) {
      link(id);
      await trackChapterRead(id, 9);
    }
    requests = [];
    expect(await sendToSites()).toBe(0);
    expect(getWaiting()).toHaveLength(64);
    expect(requests.length).toBeLessThan(15);
  });

  it('is tried again whatever a missing one is called, but not a refused token', async () => {
    intercept = () => {
      throw new Error('java.net.ConnectException');
    };
    await trackChapterRead(1, 4);
    await syncSites();
    requests = [];
    await retrySites();
    expect(requests).toHaveLength(1);

    intercept = () => refusal(401);
    await retrySites();
    requests = [];
    await retrySites();
    expect(requests).toEqual([]);
    expect(getWaiting()).toHaveLength(1);
  });

  it('does not take out what changed meanwhile', async () => {
    let release = () => {};
    intercept = () =>
      new Promise<undefined>(resolve => {
        release = () => resolve(undefined);
      });
    await trackChapterRead(1, 4);
    await editEntry(1, 'Azit', { score: 50 });
    const sending = sendToSites();
    await later(1);
    await trackChapterRead(1, 5);
    await editEntry(1, 'Azit', { score: 90 });
    intercept = undefined;
    release();
    await sending;

    expect(getWaiting()).toMatchObject([
      { payload: { progress: 5, score: 90 } },
    ]);
    expect(getLink(1, 'Azit')).toMatchObject({ progress: 5, score: 90 });
    await later(30_000);
    expect(getWaiting()).toEqual([]);
    expect(lists()).toHaveLength(2);
  });

  it('keeps everything while there is none, then sends it all at once', async () => {
    intercept = offline;
    await trackChapterRead(1, 4);
    await trackChapterRead(2, 4);
    await sendToSites();
    expect(getWaiting()).toHaveLength(2);
    expect(showToast).not.toHaveBeenCalled();

    intercept = undefined;
    requests = [];
    await retrySites();
    expect(lists()).toEqual([[expect.anything(), expect.anything()]]);
    expect(getWaiting()).toEqual([]);
    expect(showToast).toHaveBeenCalledTimes(1);
  });
});

describe('what the version before kept', () => {
  it('is taken over, whole', async () => {
    setMMKVObject('TRACK_WAITING', [
      {
        novelId: 1,
        trackerName: 'Azit',
        title: 'Novel 1',
        payload: { progress: 6, status: 'CURRENT', score: 80, volume: 2 },
        onlyForward: true,
        edited: true,
        at: START - 5000,
        error: 'Network request failed',
        failedAt: START - 4000,
      },
      {
        novelId: 2,
        trackerName: 'Azit',
        title: 'Novel 2',
        payload: { progress: 2, status: 'CURRENT' },
        onlyForward: false,
        edited: true,
        at: START - 3000,
      },
      {
        novelId: 2,
        trackerName: 'AniList',
        title: 'Novel 2',
        payload: { progress: 9 },
        onlyForward: true,
        at: START,
      },
    ]);
    setMMKVObject('AZIT_QUEUE', [
      { mediaId: 30, title: 'Novel 3', payload: { progress: 8 }, at: 1 },
    ]);
    expect(getWaiting()).toHaveLength(4);
    expect(getWaiting()).toHaveLength(4); // once

    await sendToSites();
    const [changes] = lists();
    expect(changes).toHaveLength(4);
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          media_id: 30,
          chapter: 8,
          only_forward: true,
        }),
        expect.objectContaining({
          media_id: 10,
          score: 80,
          volume: 2,
          only_forward: false,
        }),
        expect.objectContaining({
          media_id: 10,
          chapter: 6,
          only_forward: true,
          made_at: iso(START - 5000),
        }),
        expect.objectContaining({
          media_id: 20,
          chapter: 2,
          only_forward: false,
        }),
      ]),
    );
    // The other trackers' stay where they were.
    expect(getWaiting()).toMatchObject([{ trackerName: 'AniList' }]);
  });

  it('is not lost when another tracker keeps something first', () => {
    const update = {
      novelId: 1,
      title: 'Novel 1',
      payload: { progress: 6 },
      onlyForward: true,
      at: START,
    };
    setMMKVObject('TRACK_WAITING', [{ ...update, trackerName: 'Azit' }]);
    keepWaiting({ ...update, trackerName: 'Kitsu' });
    expect(getWaiting().map(({ trackerName }) => trackerName)).toEqual([
      'Kitsu',
      'Azit',
    ]);
  });
});

describe('the app opening', () => {
  const dayAgo = { wholeAt: START - 1000, idsAt: START - 1000 };

  it('asks once for what changed, and what waits wins over it', async () => {
    setLibraryState('Azit', { ...dayAgo, asOf: '2025-12-31T00:00:00Z' });
    intercept = ({ method }) =>
      method === 'POST' ? { results: [refusedChange] } : undefined;
    const refusedChange = { ok: false, error: 'No', status: 409 };
    library.entries = [entry(10, 9, { score: 30 }), entry(20, 7)];
    await editEntry(1, 'Azit', { score: 90 });
    await syncSites();

    expect(requests.filter(({ method }) => method === 'GET')).toEqual([
      expect.objectContaining({
        path: '/entries?kinds=novel&changed_since=2025-12-31T00%3A00%3A00Z',
      }),
    ]);
    expect(getLink(1, 'Azit')).toMatchObject({ progress: 9, score: 90 });
    expect(getLink(2, 'Azit')).toMatchObject({ progress: 7 });

    // Back a moment later: nothing is asked again; then, from there on.
    requests = [];
    await readSite('Azit', 60_000);
    expect(requests).toEqual([]);
    await later(60_000);
    await readSite('Azit', 60_000);
    expect(requests).toMatchObject([
      {
        path: `/entries?kinds=novel&changed_since=${encodeURIComponent(iso(START))}`,
      },
    ]);
  });

  it('follows the parts of a long list, and starts again from the first one', async () => {
    library.next = 15;
    library.entries = [entry(10, 1)];
    intercept = ({ path }) =>
      path.includes('after=15')
        ? { ...library, entries: [entry(20, 2)], next: null, as_of: 'later' }
        : undefined;
    library.media_ids = [10, 20, 30];
    await syncSites();
    expect(requests.map(({ path }) => path)).toEqual([
      '/entries?kinds=novel&with_ids=true',
      '/entries?kinds=novel&after=15',
    ]);
    expect(getLink(2, 'Azit')?.progress).toBe(2);

    await later(60_000);
    requests = [];
    library.next = null;
    await syncSites();
    expect(requests[0].path).toContain(encodeURIComponent(iso(START)));
  });

  it('unlinks what left the library, and follows a title merged into another', async () => {
    library.media_ids = [10, 99];
    intercept = ({ path }) =>
      path === '/media/30/entry' ? entry(99, 5) : undefined;
    await syncSites();
    expect(getLink(1, 'Azit')).toBeDefined();
    expect(getLink(2, 'Azit')).toBeUndefined();
    expect(getLink(3, 'Azit')).toMatchObject({ id: 99, progress: 5 });
  });

  it('asks again a site that was away', async () => {
    intercept = offline;
    await syncSites();
    intercept = undefined;
    library.entries = [entry(10, 3)];
    await retrySites();
    expect(getLink(1, 'Azit')?.progress).toBe(3);
    requests = [];
    await retrySites();
    expect(requests).toEqual([]);
  });

  it('never brings back what was there before a change was sent', async () => {
    let release = () => {};
    library.entries = [entry(10, 1)];
    intercept = ({ method }) =>
      method === 'GET'
        ? new Promise<undefined>(resolve => {
            release = () => resolve(undefined);
          })
        : undefined;
    const reading = readSite('Azit', 0);
    await later(1);
    await trackChapterRead(1, 8);
    const sending = sendToSites();
    await later(1);
    release();
    await Promise.all([reading, sending]);
    expect(getLink(1, 'Azit')?.progress).toBe(8);
  });
});

it('looks for several novels in one request', async () => {
  intercept = ({ path }) =>
    path === '/media/lookup' ? { results: [entry(40, 3), null] } : undefined;
  expect(await findManyInAzit([1, 4, 5])).toEqual([
    'skipped',
    'linked',
    'missing',
  ]);
  expect(requests).toHaveLength(1);
  expect(requests[0].body.titles).toMatchObject([
    { title: 'Novel 4', kind: 'novel' },
    { title: 'Novel 5', kind: 'novel' },
  ]);
  expect(getLink(4, 'Azit')).toMatchObject({ id: 40, progress: 3 });
});

it('sends what waits before an entry is read again, and says why it could not', async () => {
  await trackChapterRead(1, 4);
  await refreshLink(1, 'Azit');
  expect(requests).toHaveLength(1);

  intercept = offline;
  await trackChapterRead(1, 5);
  await expect(refreshLink(1, 'Azit')).rejects.toThrow('Network');
});

it('gives two changes of the same instant two times', async () => {
  await editEntry(1, 'Azit', { progress: 3 });
  await trackChapterRead(1, 4);
  expect(getParts(getAzitItems()[0]).map(({ at }) => at)).toEqual([
    START,
    START + 1,
  ]);
});
