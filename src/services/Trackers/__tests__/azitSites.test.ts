/**
 * Several Azilist sites, with the real tracker code and two made-up sites: the
 * same titles have different ids on each.
 */
import { getMMKVObject, MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import { showToast } from '@utils/showToast';
import {
  addSite,
  changeSite,
  comparableAddress,
  completeSites,
  disconnectSite,
  getAzitSites,
  getTrackerLabel,
  moveSite,
  renameSite,
  testSite,
  turnSite,
} from '../azitSites';
import { forgetMissing } from '../azitSync';
import { linkLibraryToAzit } from '../linkLibrary';
import { getShownList } from '../readingList';
import {
  getAzitNames,
  getLink,
  getLinks,
  getTrackerAuths,
  moveLinks,
  saveLink,
  trackSettings,
} from '../trackLinks';
import {
  flushAllWaiting,
  getWaiting,
  linkNovel,
  suggestInAzit,
  syncNovel,
  trackChapterRead,
  unlinkNovel,
} from '../trackSync';

const mockGetChapterNumbers = jest.fn();
const mockMarkChaptersRead = jest.fn();
const mockLibrary = jest.fn();

jest.mock('@utils/showToast', () => ({ showToast: jest.fn() }));
jest.mock('@database/queries/LibraryQueries', () => ({
  getLibraryNovelsFromDb: () => mockLibrary(),
}));
jest.mock('@database/queries/NovelQueries', () => ({
  getNovelById: (id: number) => ({
    id,
    pluginId: 'site',
    path: `/novel/${id}`,
    name: `Novel ${id}`,
  }),
}));
jest.mock('@database/queries/ChapterMarkQueries', () => ({
  getChapterNumbers: (...args: unknown[]) => mockGetChapterNumbers(...args),
}));
jest.mock('@database/queries/ChapterQueries', () => ({
  markChaptersRead: (...args: unknown[]) => mockMarkChaptersRead(...args),
  deleteChapters: jest.fn(),
}));
jest.mock('@hooks/persisted/useSettings', () => ({
  getMMKVAppSettings: () => ({}),
}));
jest.mock('@hooks/persisted/useTracker', () => ({
  getTracker: (name: string) =>
    name.startsWith('Azit')
      ? jest.requireActual('../azit').azitTracker
      : { getUserListEntry: async () => ({}) },
}));
jest.mock('@services/plugin/fetch', () => ({
  resolveUrl: (_plugin: string, path: string) => `https://site.test${path}`,
}));
jest.mock('@plugins/pluginManager', () => ({
  getPlugin: () => ({ name: 'Site' }),
}));

type Title = { chapter: number; anilist_id?: number; in_library?: boolean };
type FakeSite = {
  instance_id?: string;
  username: string;
  token: string;
  /** Down (no answer), or never answering. */
  state?: 'down' | 'silent';
  titles: Record<number, Title>;
  writes: { media_id: number; chapter?: number }[];
};
let home: FakeSite;
let friend: FakeSite;
let hosts: Record<string, FakeSite>;
/** Requests to a silent site: they end when their time is up. */
let hanging: (() => void)[] = [];
const speakAgain = (site: FakeSite) => {
  site.state = undefined;
  hanging.splice(0).forEach(giveUp => giveUp());
};

const json = (body: unknown, status = 200) =>
  ({
    ok: status < 400,
    status,
    json: async () => body,
  }) as unknown as Response;
const entryOf = (site: FakeSite, id: number) => {
  const { chapter, anilist_id, in_library = true } = site.titles[id];
  return {
    media_id: id,
    title: `Title ${id}`,
    in_library,
    status: 'current',
    progress: { chapter },
    anilist_id,
  };
};
const write = (site: FakeSite, body: any) => {
  site.writes.push({ media_id: body.media_id, chapter: body.chapter });
  if (!site.titles[body.media_id]) {
    return undefined;
  }
  site.titles[body.media_id].chapter = body.chapter;
  return entryOf(site, body.media_id);
};
const fakeFetch = async (address: string, init: any): Promise<Response> => {
  // Read as the phone does: any case, and the usual port left out.
  const [, typed, path] = /^https?:\/\/([^/]+)(.*)$/i.exec(address)!;
  const host = typed.toLowerCase().replace(/:80$/, '');
  const site = hosts[host];
  if (site?.state === 'silent') {
    return new Promise((_, reject) => {
      hanging.push(() => reject(new Error('Aborted')));
    });
  }
  if (!site || site.state === 'down') {
    throw new TypeError('Network request failed');
  }
  if (init.headers.Authorization !== `Bearer ${site.token}`) {
    return json({ detail: 'no' }, 401);
  }
  const body = init.body ? JSON.parse(init.body) : undefined;
  if (path === '/api/v1/devices/me') {
    const { username, instance_id } = site;
    return json({ ok: true, username, instance_id });
  }
  if (path === '/api/v1/media/lookup') {
    return json({
      results: body.titles.map(({ anilist_id }: any) => {
        const id = Object.keys(site.titles)
          .map(Number)
          .find(key => site.titles[key].anilist_id === anilist_id);
        return anilist_id && id ? entryOf(site, id) : null;
      }),
    });
  }
  if (path === '/api/v1/entries') {
    return json({
      results: body.changes.map((change: any) => {
        const entry = write(site, change);
        return entry
          ? { ok: true, entry }
          : { ok: false, error: 'gone', status: 404 };
      }),
    });
  }
  if (path.startsWith('/api/v1/entries?')) {
    const ids = Object.keys(site.titles).map(Number);
    return json({
      entries: ids.map(id => entryOf(site, id)),
      next: null,
      as_of: '2026-01-01T00:00:00Z',
      media_ids: ids,
    });
  }
  const id = Number(/media\/(\d+)\/entry$/.exec(path)?.[1]);
  return site.titles[id] ? json(entryOf(site, id)) : json({}, 404);
};

const NOVEL = 7;
const HOME = '192.168.1.10:8080';
const FRIEND = 'friend.test';
const linkTo = (name: 'Azit' | `Azit-${string}` | 'AniList', id: number) =>
  saveLink(NOVEL, name, {
    id,
    title: 'Novel',
    coverImage: '',
    status: 'CURRENT',
    progress: 0,
    score: 0,
  });
/** The login as the versions before several sites stored it. */
const oldLogin = () =>
  setMMKVObject('TRACKERS', {
    Azit: {
      name: 'Azit',
      auth: {
        accessToken: 'home-token',
        expiresAt: '2999-01-01T00:00:00.000Z',
        meta: { server: `http://${HOME}`, scoreFormat: 'POINT_10_DECIMAL' },
      },
    },
  });
const labels = () => getAzitSites().map(site => site.label);
const settle = () => new Promise(resolve => setTimeout(resolve, 20));

beforeEach(() => {
  jest.clearAllMocks();
  MMKVStorage.clearAll();
  forgetMissing();
  hanging = [];
  home = {
    instance_id: 'aaa',
    username: 'reader',
    token: 'home-token',
    titles: { 42: { chapter: 0, anilist_id: 500 } },
    writes: [],
  };
  friend = {
    instance_id: 'bbb',
    username: 'guest',
    token: 'friend-token',
    titles: {
      9: { chapter: 0, anilist_id: 500 },
      42: { chapter: 0, anilist_id: 600 },
    },
    writes: [],
  };
  hosts = { [HOME]: home, 'azit.test': home, [FRIEND]: friend };
  jest.spyOn(global, 'fetch').mockImplementation(fakeFetch as any);
  mockGetChapterNumbers.mockResolvedValue([]);
  mockMarkChaptersRead.mockResolvedValue(undefined);
});

describe('the site linked before', () => {
  it('keeps its login, its novels and what waits', async () => {
    oldLogin();
    linkTo('Azit', 42);
    home.state = 'down';
    await trackChapterRead(NOVEL, 3);
    await flushAllWaiting();
    expect(getWaiting()).toHaveLength(1);
    expect(getAzitSites()).toMatchObject([
      { name: 'Azit', label: HOME, isOn: true, isMain: true },
    ]);
    expect(getTrackerLabel('Azit')).toBe('Azilist');

    home.state = undefined;
    await addSite(FRIEND, 'friend-token');
    expect(getLink(NOVEL, 'Azit')?.id).toBe(42);
    expect(await flushAllWaiting()).toBe(1);
    // Title 42 of the other site is another one.
    expect(home.writes).toEqual([{ media_id: 42, chapter: 3 }]);
    expect(friend.writes).toEqual([]);
  });

  it('gets its id later, and is then refused under another address', async () => {
    oldLogin();
    await completeSites();
    expect(getAzitSites()[0].auth.meta).toMatchObject({
      instanceId: 'aaa',
      username: 'reader',
    });
    await expect(addSite('https://azit.test', 'home-token')).rejects.toThrow(
      HOME,
    );
    expect(labels()).toEqual([HOME]);
  });
});

describe('the same site', () => {
  it('is refused by its id, and by its address when it gives none', async () => {
    await addSite(HOME, 'home-token');
    renameSite('Azit', 'Home');
    await expect(addSite('azit.test', 'home-token')).rejects.toThrow('Home');

    friend.instance_id = undefined;
    await addSite(FRIEND, 'friend-token');
    await expect(
      addSite('HTTP://Friend.test:80/', 'friend-token'),
    ).rejects.toThrow(FRIEND);
    expect(labels()).toEqual(['Home', FRIEND]);
  });

  it('is used once when both addresses were linked before it gave its id', async () => {
    home.instance_id = undefined;
    await addSite(HOME, 'home-token');
    await addSite('azit.test', 'home-token');
    expect(getAzitNames()).toHaveLength(2);

    home.instance_id = 'aaa';
    await completeSites();
    expect(getAzitNames()).toHaveLength(1);
    const off = getAzitSites().find(site => !site.isOn)!;
    expect(() => turnSite(off.name, true)).toThrow();
  });

  it('is checked again when its address or its token changes', async () => {
    await addSite(HOME, 'home-token');
    const other = await addSite(FRIEND, 'friend-token');

    await expect(changeSite(other, HOME, 'home-token')).rejects.toThrow();
    await expect(changeSite('Azit', FRIEND, 'friend-token')).rejects.toThrow();
    await expect(changeSite('Azit', 'azit.test', 'wrong')).rejects.toThrow();
    expect(labels()).toEqual([HOME, FRIEND]);

    // Without a new token, the one it has is kept.
    await changeSite('Azit', 'azit.test', '');
    expect(labels()).toEqual(['azit.test', FRIEND]);
    expect(getTrackerAuths().Azit?.accessToken).toBe('home-token');
  });

  it('is told from a new one at the same address', async () => {
    await addSite(HOME, 'home-token');
    expect(await testSite('Azit')).toBe('reader');
    home.instance_id = 'ccc';
    await expect(testSite('Azit')).rejects.toThrow();
  });
});

describe('a site disconnected', () => {
  it('finds its novels again, and never gives them to another one', async () => {
    await addSite(HOME, 'home-token');
    linkTo('Azit', 42);
    disconnectSite('Azit');
    expect(getAzitSites()).toEqual([]);

    expect(await addSite(FRIEND, 'friend-token')).toBe('Azit-bbb');
    expect(getLink(NOVEL, 'Azit-bbb')).toBeUndefined();
    expect(await addSite('azit.test', 'home-token')).toBe('Azit');
    expect(getLink(NOVEL, 'Azit')?.id).toBe(42);
  });
});

describe('two sites', () => {
  let other: 'Azit' | `Azit-${string}`;
  beforeEach(async () => {
    await addSite(HOME, 'home-token');
    other = await addSite(FRIEND, 'friend-token');
    linkTo('Azit', 42);
    linkTo(other, 9);
  });

  it('both get a chapter read, each with its own id', async () => {
    await trackChapterRead(NOVEL, 5);
    await flushAllWaiting();
    expect(home.writes).toEqual([{ media_id: 42, chapter: 5 }]);
    expect(friend.writes).toEqual([{ media_id: 9, chapter: 5 }]);
  });

  it('go on without the one that is down, which catches up alone', async () => {
    home.state = 'down';
    await trackChapterRead(NOVEL, 5);
    await flushAllWaiting();
    expect(friend.writes).toEqual([{ media_id: 9, chapter: 5 }]);
    expect(getWaiting()).toMatchObject([
      { trackerName: 'Azit', payload: { progress: 5 } },
    ]);
    expect(showToast).not.toHaveBeenCalled();

    home.state = undefined;
    await flushAllWaiting();
    expect(home.writes).toEqual([{ media_id: 42, chapter: 5 }]);
    expect(friend.writes).toHaveLength(1);
    expect(getWaiting()).toEqual([]);
  });

  it('do not wait for one that never answers, even to link a novel', async () => {
    home.state = 'silent';
    await unlinkNovel(NOVEL, 'Azit');
    void trackChapterRead(NOVEL, 5);
    await settle();
    void flushAllWaiting();
    await settle();
    expect(friend.writes).toEqual([{ media_id: 9, chapter: 5 }]);
    speakAgain(home);
    await settle();
  });

  it('say which one refuses', async () => {
    friend.token = 'revoked';
    await trackChapterRead(NOVEL, 5);
    await flushAllWaiting();
    expect(home.writes).toHaveLength(1);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining(`Azilist (${FRIEND}): `),
    );
  });

  it('leave out the one turned off, whose login stays', async () => {
    turnSite('Azit', false);
    await trackChapterRead(NOVEL, 5);
    await flushAllWaiting();
    expect(home.writes).toEqual([]);
    expect(getAzitSites()).toMatchObject([
      { name: 'Azit', isOn: false, isMain: false },
      { name: other, isOn: true, isMain: true },
    ]);
    turnSite('Azit', true);
    await trackChapterRead(NOVEL, 6);
    await flushAllWaiting();
    expect(home.writes).toEqual([{ media_id: 42, chapter: 6 }]);
  });

  it('are told apart by name, in the order chosen', () => {
    setMMKVObject('TRACKERS', {
      AniList: { name: 'AniList', auth: { accessToken: 'a' } },
      ...getMMKVObject<object>('TRACKERS'),
      Kitsu: { name: 'Kitsu', auth: { accessToken: 'k' } },
    });
    renameSite(other, ' Friend ');
    moveSite(other, -1);
    expect(labels()).toEqual(['Friend', HOME]);
    expect(Object.keys(getTrackerAuths())).toEqual([
      'AniList',
      other,
      'Azit',
      'Kitsu',
    ]);
    expect(getTrackerLabel(other)).toBe('Azilist (Friend)');
    renameSite(other, '');
    expect(labels()[0]).toBe(FRIEND);
  });

  it('link a novel by the AniList id the other one knows', async () => {
    await unlinkNovel(NOVEL, other);
    friend.titles[9].in_library = false;
    await linkNovel(NOVEL, 'Azit', { id: 42, title: 'T', coverImage: '' });
    expect(await suggestInAzit(NOVEL, other)).toMatchObject({
      id: 9,
      libraryStatus: null,
    });
    friend.titles[9].in_library = true;
    await syncNovel(NOVEL);
    await settle();
    expect(getLink(NOVEL, other)?.id).toBe(9);
  });

  it('show what the main one says, else the next one', async () => {
    const chapters = [1, 2, 3, 4].map(number => ({
      id: number,
      unread: true,
      recognizedNumber: number,
    }));
    mockGetChapterNumbers.mockResolvedValue(chapters);
    home.titles[42].chapter = 2;
    friend.titles[9].chapter = 4;
    expect(await syncNovel(NOVEL)).toBe(2);
    expect(await getShownList('Azit')).toMatchObject({ from: 'Azit' });

    home.state = 'down';
    // Opened again later: what was read of the sites is no longer fresh.
    MMKVStorage.remove('AZIT_LIBRARY_Azit');
    expect(await syncNovel(NOVEL)).toBe(4);
    MMKVStorage.remove('TRACK_READING_LIST_Azit');
    expect(await getShownList('Azit')).toMatchObject({
      from: other,
      entries: [{ id: 42 }, { id: 9 }],
    });
  });

  it('catch up when a novel is opened, without waiting for the second', async () => {
    mockGetChapterNumbers.mockResolvedValue([
      { id: 1, unread: false, recognizedNumber: 1 },
      { id: 2, unread: false, recognizedNumber: 2 },
    ]);
    friend.state = 'silent';
    expect(await syncNovel(NOVEL)).toBe(0);
    void flushAllWaiting();
    await settle();
    expect(home.writes).toEqual([{ media_id: 42, chapter: 2 }]);

    speakAgain(friend);
    await syncNovel(NOVEL);
    await settle();
    await flushAllWaiting();
    expect(friend.writes).toEqual([{ media_id: 9, chapter: 2 }]);
  });

  it('keep all their links when a novel changes source', () => {
    moveLinks(NOVEL, 8);
    expect(getLinks({ novelId: NOVEL })).toEqual([]);
    expect(getLink(8, 'Azit')?.id).toBe(42);
    expect(getLink(8, other)?.id).toBe(9);
  });

  it('link the library each, even with one down, and keep AniList for it', async () => {
    trackSettings.autoLinkAzit.set(false);
    const ids = [1, 2, 3, 4, 5];
    mockLibrary.mockResolvedValue(ids.map(id => ({ id, name: `Novel ${id}` })));
    ids.forEach(id =>
      saveLink(id, 'AniList', {
        id: 500,
        title: '',
        coverImage: '',
        status: 'CURRENT',
        progress: 0,
        score: 0,
      }),
    );
    home.state = 'down';
    const data = { fromAniList: true, unlinkAniList: true };
    const report = await linkLibraryToAzit(data, jest.fn());
    expect(report.sites).toMatchObject([
      { name: `Azilist (${HOME})`, linked: 0, failed: { length: 5 } },
      { name: `Azilist (${FRIEND})`, linked: 5, failed: [] },
    ]);
    expect(getLink(1, 'AniList')).toBeDefined();

    home.state = undefined;
    await linkLibraryToAzit(data, jest.fn());
    expect(getLink(1, 'Azit')?.id).toBe(42);
    expect(getLink(1, other)?.id).toBe(9);
    expect(getLink(1, 'AniList')).toBeUndefined();
  });
});

it('compares addresses however they are typed', () => {
  expect(comparableAddress('http://Azit.Test:80/')).toBe('azit.test');
  expect(comparableAddress('https://azit.test:443')).toBe('azit.test');
  expect(comparableAddress('azit.test:8080')).toBe('azit.test:8080');
  expect(comparableAddress('http://azit.test/Sub/')).toBe('azit.test/Sub');
});
