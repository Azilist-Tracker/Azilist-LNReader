import { convertFormDataAsync } from 'expo/src/winter/fetch/convertFormData';
import { MMKVStorage } from '@utils/mmkv/mmkv';
import type { NovelInfo } from '@database/types';
import type { AzitAuth } from '../azit';
import {
  type AzitCandidate,
  createInAzit,
  getImageType,
  prepareCreation,
  toList,
  uploadCover,
} from '../azitCreate';
import { getLink, saveLink } from '../trackLinks';

const mockGetChapterNumbers = jest.fn();
const mockDownloadFile = jest.fn();
const mockFetchText = jest.fn();
const mockReadAsString = jest.fn();

jest.mock('expo-file-system', () => ({
  File: class {
    bytes = async () => new TextEncoder().encode('the picture');
  },
}));
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  deleteAsync: jest.fn().mockResolvedValue(undefined),
  EncodingType: { Base64: 'base64' },
  readAsStringAsync: (...args: unknown[]) => mockReadAsString(...args),
}));
jest.mock('@database/queries/ChapterMarkQueries', () => ({
  getChapterNumbers: (...args: unknown[]) => mockGetChapterNumbers(...args),
}));
jest.mock('@plugins/helpers/fetch', () => ({
  downloadFile: (...args: unknown[]) => mockDownloadFile(...args),
  fetchText: (...args: unknown[]) => mockFetchText(...args),
}));
jest.mock('@plugins/pluginManager', () => ({
  getPlugin: () => ({
    name: 'Site',
    imageRequestInit: { headers: { Referer: 'https://site.test' } },
  }),
}));
jest.mock('../trackSync', () => ({
  getNovelPage: () => ({ novelUrl: 'https://site.test/n', siteName: 'Site' }),
  getLastReadNumber: (chapters: any[]) =>
    chapters.filter(chapter => !chapter.unread).length,
}));

const auth: AzitAuth = {
  accessToken: 'azd_token',
  expiresAt: new Date(),
  meta: { server: 'http://azit.test', scoreFormat: 'POINT_10_DECIMAL' },
};
const novel = {
  id: 7,
  pluginId: 'site',
  path: '/n',
  name: 'My novel',
  cover: 'https://site.test/cover.jpg',
  summary: 'From the app',
  author: 'Ann, Bob',
  genres: 'Action, Fantasy',
  status: 'Completed',
} as NovelInfo;
const preview = {
  title: 'My novel',
  alt_titles: ['Other name'],
  cover_url: 'https://site.test/big.jpg',
  description: 'From the page',
  release_status: 'releasing',
  total: 3,
  genres: ['Drama'],
  authors: [],
  existing: null,
  similar: [
    {
      media_id: 2,
      title: 'My novel 2',
      type: 'Novel',
      cover_url: '/c',
      status: null,
      progress: {},
      their_name: 'My novel II',
    },
  ],
};
const made = {
  media_id: 11,
  title: 'My novel',
  created: true,
  cover_url: '/c',
  progress: { chapter: 3 },
  status: 'completed',
};
const chapters = (read: number) =>
  [1, 2, 3].map(number => ({
    recognizedNumber: number,
    unread: number > read,
    readTime: number > read ? null : `2026-01-0${number}T10:00:00`,
  }));

let fetchMock: jest.SpyInstance;
const respond = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce({
    ok: status < 400,
    status,
    json: async () => body,
  });

beforeEach(() => {
  jest.clearAllMocks();
  MMKVStorage.clearAll();
  fetchMock = jest.spyOn(global, 'fetch').mockReset();
  mockGetChapterNumbers.mockResolvedValue(chapters(2));
  mockFetchText.mockResolvedValue('<html>page</html>');
  mockDownloadFile.mockResolvedValue(undefined);
  mockReadAsString.mockResolvedValue('UklGRiQAAABXRUJQ');
});

it('fills the form from the page and from the app', async () => {
  respond(preview);
  const draft = await prepareCreation(auth, novel);

  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
    url: 'https://site.test/n',
    kind: 'novel',
    fallback_title: 'My novel',
    source_html: '<html>page</html>',
    known: {
      description: 'From the app',
      authors: ['Ann', 'Bob'],
      genres: ['Action', 'Fantasy'],
      release_status: 'finished',
      total: 3,
    },
  });
  expect(draft.form).toEqual({
    title: 'My novel',
    altTitles: ['Other name'],
    cover: 'https://site.test/cover.jpg',
    description: 'From the app',
    authors: ['Ann', 'Bob'],
    genres: ['Action', 'Fantasy'],
    releaseStatus: 'finished',
    total: 3,
    status: 'current',
    chapter: 2,
    startedOn: '2026-01-01',
    finishedOn: undefined,
  });
  // The type is picked by hand, never guessed.
  expect(draft.form.type).toBeUndefined();
  expect(draft.covers).toHaveLength(2);
  expect(draft.similar[0]).toMatchObject({
    id: 2,
    theirName: 'My novel II',
    coverImage: 'http://azit.test/c',
  });
});

it('still works when the page cannot be read', async () => {
  mockFetchText.mockRejectedValue(new Error('blocked'));
  respond(preview);
  await expect(prepareCreation(auth, novel)).resolves.toBeDefined();
});

it('takes my entry from AniList first, and gives its id', async () => {
  saveLink(7, 'AniList', {
    id: 100,
    title: 'A',
    coverImage: '',
    status: 'PAUSED',
    progress: 9,
    score: 80,
  });
  respond(preview);
  const { form } = await prepareCreation(auth, novel);
  expect(form).toMatchObject({ status: 'paused', chapter: 9, score: 80 });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).anilist_id).toBe(100);
});

it('takes each value from the first tracker that has it', async () => {
  const other = { id: 1, title: 'A', coverImage: '' };
  saveLink(7, 'MyAnimeList', {
    ...other,
    status: 'COMPLETED',
    progress: 5,
    score: 7,
    startedOn: '2025-05-01',
  });
  saveLink(7, 'AniList', {
    ...other,
    status: 'PAUSED',
    progress: 9,
    score: 0,
  });
  respond(preview);
  const { form } = await prepareCreation(auth, novel);
  expect(form).toMatchObject({
    status: 'paused',
    chapter: 9,
    score: 70,
    startedOn: '2025-05-01',
    finishedOn: undefined,
  });
});

it('marks a finished novel read whole as completed', async () => {
  mockGetChapterNumbers.mockResolvedValue(chapters(3));
  respond(preview);
  const { form } = await prepareCreation(auth, novel);
  expect(form).toMatchObject({
    status: 'completed',
    startedOn: '2026-01-01',
    finishedOn: '2026-01-03',
  });
});

describe('the cover', () => {
  it('is read with the headers of the site and sent as what it is', async () => {
    const append = jest.spyOn(FormData.prototype, 'append');
    respond({ id: 33 });
    expect(await uploadCover(auth, novel, novel.cover!)).toBe(33);
    expect(mockDownloadFile.mock.calls[0][2]).toEqual({
      headers: { Referer: 'https://site.test' },
    });
    // The address says .jpg, the file is a webp.
    expect(append).toHaveBeenCalledWith(
      'file',
      expect.objectContaining({ name: 'cover.webp', type: 'image/webp' }),
    );
    // What Expo's fetch, the app's, really makes of it.
    const part = append.mock.calls.at(-1)!;
    const { body } = await convertFormDataAsync({
      entries: () => [part],
    } as unknown as FormData);
    expect(new TextDecoder().decode(body)).toMatch(
      /filename="cover.webp"\r\ncontent-type: image\/webp\r\n\r\nthe picture\r\n/,
    );
  });

  it('is left to Azilist when it cannot be read', async () => {
    mockReadAsString.mockResolvedValue('PGh0bWw+'); // <html>
    expect(await uploadCover(auth, novel, novel.cover!)).toBeUndefined();
    mockDownloadFile.mockRejectedValue(new Error('403'));
    expect(await uploadCover(auth, novel, novel.cover!)).toBeUndefined();
    expect(await uploadCover(auth, novel, undefined)).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('knows the common formats', () => {
    expect(getImageType('/9j/4AAQ')?.mimeType).toBe('image/jpeg');
    expect(getImageType('iVBORw0KGgoAAA')?.mimeType).toBe('image/png');
    expect(getImageType('PCFET0NU')).toBeUndefined();
  });
});

it('creates the title as the form shows it and links the novel', async () => {
  respond(preview);
  const draft = await prepareCreation(auth, novel);
  respond({ id: 33 });
  respond(made);
  const result = await createInAzit(auth, novel, draft, {
    ...draft.form,
    type: 'web_novel',
    title: ' Renamed ',
    score: 85,
  });

  expect(result).toEqual({ created: true, hasCover: true });
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toMatchObject({
    title: 'Renamed',
    type_slug: 'web_novel',
    cover_image_id: 33,
    force_create: true,
    status: 'current',
    chapter: 2,
    score: 85,
    link_label: 'Site',
    edited: { alt_titles: ['Other name'], authors: ['Ann', 'Bob'], total: 3 },
  });
  expect(getLink(7, 'Azit')).toMatchObject({ id: 11, progress: 3 });
});

it('links to a title of Azilist instead, without sending a cover', async () => {
  respond(preview);
  const draft = await prepareCreation(auth, novel);
  respond({ ...made, media_id: 2, created: false });
  await createInAzit(auth, novel, draft, draft.form, 2);
  const body = JSON.parse(fetchMock.mock.calls[1][1].body);
  expect(body.media_id).toBe(2);
  expect(body.force_create).toBeUndefined();
  expect(body.edited).toBeUndefined();
  expect(getLink(7, 'Azit')?.id).toBe(2);
});

it('gives its cover to a title of Azilist that has none', async () => {
  respond(preview);
  const draft = await prepareCreation(auth, novel);
  const bare = { id: 2, title: 'My novel', coverImage: '' } as AzitCandidate;
  respond({ id: 33 });
  respond({ ...made, media_id: 2, created: false });
  await createInAzit(auth, novel, { ...draft, existing: bare }, draft.form, 2);
  const body = JSON.parse(fetchMock.mock.calls[2][1].body);
  expect(body).toMatchObject({ media_id: 2, cover_image_id: 33 });
});

it('reads lists separated by commas', () => {
  expect(toList(' A, B ,,A')).toEqual(['A', 'B']);
  expect(toList(null)).toEqual([]);
});
