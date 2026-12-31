import {
  authenticateWithCredentials,
  type AzitAuth,
  azitTracker,
  lookupInAzit,
  normalizeServer,
} from '../azit';

const auth: AzitAuth = {
  accessToken: 'azd_token',
  expiresAt: new Date(),
  meta: { server: 'http://azit.test', scoreFormat: 'POINT_10_DECIMAL' },
};
const answer = (body: unknown, status = 200) =>
  ({
    ok: status < 400,
    status,
    json: async () => body,
  }) as unknown as Response;
const entry = {
  media_id: 5,
  title: 'Title',
  type: 'Light novel',
  in_library: true,
  status: 'paused',
  progress: { chapter: 12.5, volume: 2 },
  score: 85,
  total: 40,
  cover_url: '/api/v1/images/1/file',
  started_on: '2026-01-02',
  finished_on: null,
};
let fetchMock: jest.SpyInstance;
const sent = (call = 0) => JSON.parse(fetchMock.mock.calls[call][1].body);
/** The only change of a list. */
const sentChange = (call = 0) => sent(call).changes[0];
const asked = (call = 0) =>
  String(fetchMock.mock.calls[call][0]).replace('http://azit.test', '');
const taken = (...entries: unknown[]) =>
  answer({ results: entries.map(item => ({ ok: true, entry: item })) });

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock = jest
    .spyOn(global, 'fetch')
    .mockReset()
    .mockResolvedValue(answer(entry));
});

it('reads an address as it is usually typed', () => {
  expect(normalizeServer(' azit.local:8080/ ')).toBe('http://azit.local:8080');
  expect(normalizeServer('https://azit.test')).toBe('https://azit.test');
});

it('checks the address and the token before keeping them', async () => {
  fetchMock.mockResolvedValueOnce(answer({ ok: true }));
  await expect(
    authenticateWithCredentials('azit.test', ' azd_token '),
  ).resolves.toMatchObject({
    accessToken: 'azd_token',
    meta: { server: 'http://azit.test' },
  });
  expect(fetchMock.mock.calls[0][1].headers['X-Azit-App']).toBe('lnreader');

  fetchMock.mockResolvedValueOnce(answer({}, 401));
  await expect(authenticateWithCredentials('azit.test', 'x')).rejects.toThrow(
    'Invalid or revoked device token',
  );
  await expect(authenticateWithCredentials(' ', 'x')).rejects.toThrow();
});

it('reads an entry whole', async () => {
  expect(await azitTracker.getUserListEntry(5, auth)).toEqual({
    id: 5,
    title: 'Title',
    coverImage: 'http://azit.test/api/v1/images/1/file',
    status: 'PAUSED',
    progress: 12.5,
    volume: 2,
    score: 85,
    totalChapters: 40,
    startedOn: '2026-01-02',
    finishedOn: null,
  });
});

it('sends only what changes, and the page of a chapter read', async () => {
  fetchMock.mockResolvedValue(taken(entry));
  await azitTracker.updateUserListEntry(5, { score: 0 }, auth);
  expect(asked()).toBe('/api/v1/entries');
  expect(sentChange()).toEqual({
    media_id: 5,
    title: 'Novel',
    kind: 'novel',
    create_if_missing: false,
    only_forward: false,
    score: null,
  });

  await azitTracker.updateUserListEntry(
    5,
    { progress: 3, status: 'COMPLETED', finishedOn: '2026-02-03' },
    auth,
    {
      title: 'Mine',
      onlyForward: true,
      chapterUrl: 'https://site.test/3',
      novelUrl: 'https://site.test',
      siteName: 'Site',
      madeAt: Date.UTC(2026, 1, 3, 10),
    },
  );
  expect(sentChange(1)).toMatchObject({
    title: 'Mine',
    made_at: '2026-02-03T10:00:00.000Z',
    only_forward: true,
    chapter: 3,
    status: 'completed',
    finished_on: '2026-02-03',
    url: 'https://site.test/3',
    home_url: 'https://site.test',
    link_label: 'Site',
  });
});

it('gives each update of a batch its own answer', async () => {
  fetchMock.mockResolvedValueOnce(
    answer({
      results: [
        { ok: true, entry },
        { ok: false, error: 'nope', status: 404 },
      ],
    }),
  );
  const update = { payload: { progress: 1 }, context: { title: 'A' } };
  const [first, second] = await azitTracker.updateMany!(
    [
      { id: 5, ...update },
      { id: 6, ...update },
    ],
    auth,
  );
  expect(first).toMatchObject({ id: 5, progress: 12.5 });
  expect(second).toBeInstanceOf(Error);
  expect((second as Error).message).toBe('This title is no longer in Azilist');
});

it('adds a title picked from the catalogue to the library', async () => {
  fetchMock
    .mockResolvedValueOnce(answer({ ...entry, in_library: false }))
    .mockResolvedValueOnce(taken(entry));
  await azitTracker.linkEntry!(5, auth);
  expect(sentChange(1)).toMatchObject({ media_id: 5, create_if_missing: true });

  fetchMock.mockClear();
  await azitTracker.linkEntry!(5, auth);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('always ends a search with "Create in Azilist"', async () => {
  fetchMock.mockResolvedValueOnce(
    answer({ items: [{ id: 1, title: 'Found', cover_url: null }] }),
  );
  const results = await azitTracker.handleSearch('My novel', auth);
  expect(results.map(result => result.id)).toEqual([1, 'create:My novel']);
});

it('lists the novels being read, and says when nothing matches', async () => {
  fetchMock.mockResolvedValueOnce(
    answer({
      entries: [{ ...entry, media_id: 3, title: 'T', cover_url: '/c' }],
      next: 3,
      as_of: '2026-01-01T00:00:00Z',
      media_ids: null,
    }),
  );
  fetchMock.mockResolvedValueOnce(
    answer({
      entries: [],
      next: null,
      as_of: '2026-01-01T00:00:01Z',
      media_ids: null,
    }),
  );
  expect(await azitTracker.getReadingList!(auth)).toEqual([
    { id: 3, title: 'T', coverImage: 'http://azit.test/c', progress: 12.5 },
  ]);
  expect([asked(0), asked(1)]).toEqual([
    '/api/v1/entries?kinds=novel&status=current',
    '/api/v1/entries?kinds=novel&status=current&after=3',
  ]);

  fetchMock.mockResolvedValueOnce(answer({ results: [null] }));
  expect(await lookupInAzit(auth, { title: 'T' })).toBeNull();
  expect(asked(2)).toBe('/api/v1/media/lookup');
  expect(sent(2)).toEqual({ titles: [{ title: 'T', kind: 'novel' }] });
});

it('removes an entry', async () => {
  fetchMock.mockResolvedValueOnce(answer(undefined, 204));
  await azitTracker.removeEntry!(5, auth);
  expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
  expect(asked()).toBe('/api/v1/media/5/entry');
  expect(azitTracker.getEntryUrl!(5, auth)).toBe('http://azit.test/media/5');
});
