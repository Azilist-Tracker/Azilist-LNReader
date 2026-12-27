/**
 * "Create in Azit": the novel's own page is read the way its site gives it to
 * this app, Azit says what it would make of it, and the form shows that, with
 * what the app knows for the rest, to check and change before anything is
 * made. The cover is sent as a file, read with the site's own headers.
 */
import { File } from 'expo-file-system';
import {
  cacheDirectory,
  deleteAsync,
  EncodingType,
  readAsStringAsync,
} from 'expo-file-system/legacy';
import type { NovelInfo } from '@database/types';
import { getChapterNumbers } from '@database/queries/ChapterMarkQueries';
import { downloadFile, fetchText } from '@plugins/helpers/fetch';
import { NovelStatus } from '@plugins/types';
import { getTrackNumber } from '@utils/chapterEdition';
import {
  type AzitAuth,
  type AzitEntry,
  absoluteUrl,
  callAzit,
  toLink,
} from './azit';
import type { TrackerName, UserListStatus } from './index';
import { getLinks, getTrackerAuths, saveLink } from './trackLinks';
import { getLastReadNumber, getNovelPage } from './trackSync';

export type AzitNovelType = 'novel' | 'light_novel' | 'web_novel';
export type AzitReleaseStatus =
  | 'releasing'
  | 'finished'
  | 'hiatus'
  | 'cancelled'
  | 'not_yet_released';
export type AzitEntryStatus =
  | 'current'
  | 'planning'
  | 'completed'
  | 'paused'
  | 'dropped'
  | 'repeating';

/** The new title and my entry, as the form holds them. */
export type AzitCreateForm = {
  title: string;
  altTitles: string[];
  /** Always picked by hand: a site rarely says which one it is. */
  type?: AzitNovelType;
  cover?: string;
  description: string;
  authors: string[];
  genres: string[];
  releaseStatus?: AzitReleaseStatus;
  total?: number;
  status: AzitEntryStatus;
  chapter?: number;
  volume?: number;
  /** 0-100 */
  score?: number;
  startedOn?: string;
  finishedOn?: string;
};

/** A title of Azit that could be this novel. */
export type AzitCandidate = {
  id: number;
  title: string;
  coverImage: string;
  type: string;
  status: string | null;
  progress: number;
  /** The names that are close, when it is not the same page. */
  theirName?: string;
};

export type AzitCreateDraft = {
  form: AzitCreateForm;
  /** The covers to choose from: the app's, the page's. */
  covers: string[];
  /** The title Azit already has for this page, AniList id or name. */
  existing?: AzitCandidate;
  similar: AzitCandidate[];
  pageUrl?: string;
  siteName?: string;
  /** What the preview was asked with, sent again to create. */
  request: Record<string, unknown>;
};

type PagePreview = {
  title: string;
  alt_titles: string[];
  cover_url: string | null;
  description: string | null;
  release_status: AzitReleaseStatus | null;
  total: number | null;
  genres: string[];
  authors: string[];
  existing: AzitEntry | null;
  similar: (AzitEntry & { their_name: string })[];
};

const MAX_PAGE_LENGTH = 2_900_000;

const releaseStatuses: Partial<Record<string, AzitReleaseStatus>> = {
  [NovelStatus.Ongoing]: 'releasing',
  [NovelStatus.Completed]: 'finished',
  [NovelStatus.PublishingFinished]: 'finished',
  [NovelStatus.OnHiatus]: 'hiatus',
  [NovelStatus.Cancelled]: 'cancelled',
};

/** "Fantasy, Action" -> ["Fantasy", "Action"] */
export const toList = (text: string | null | undefined): string[] => [
  ...new Set(
    (text ?? '')
      .split(/[,\n]/)
      .map(item => item.trim())
      .filter(Boolean),
  ),
];

const entryStatuses: Record<UserListStatus, AzitEntryStatus> = {
  CURRENT: 'current',
  PLANNING: 'planning',
  COMPLETED: 'completed',
  DROPPED: 'dropped',
  PAUSED: 'paused',
  REPEATING: 'repeating',
};

/** The other trackers count to 10, and some of AniList's formats to 100, 5 or 3. */
const toScore100 = (
  trackerName: TrackerName,
  score: number,
  aniListFormat?: string,
): number | undefined => {
  if (!score) {
    return undefined;
  }
  switch (trackerName) {
    case 'Kitsu':
      return Math.round(score * 5); // half points, out of 20
    case 'AniList':
      switch (aniListFormat) {
        case 'POINT_10':
        case 'POINT_10_DECIMAL':
          return Math.round(score * 10);
        case 'POINT_5':
          return Math.round(score * 20);
        case 'POINT_3': // AniList's own values for its three smileys
          return [35, 60, 85][Math.round(score) - 1];
        default:
          return Math.min(100, Math.round(score));
      }
    default:
      return Math.min(100, Math.round(score * 10));
  }
};

/**
 * My entry: each value from the first tracker that has it (AniList first), else
 * from the chapters read here.
 */
const getEntry = async (
  novel: NovelInfo,
): Promise<
  Pick<
    AzitCreateForm,
    'status' | 'chapter' | 'score' | 'startedOn' | 'finishedOn'
  >
> => {
  const links = getLinks({ novelId: novel.id })
    .filter(({ trackerName }) => trackerName !== 'Azit')
    .sort(
      (a, b) =>
        Number(b.trackerName === 'AniList') -
        Number(a.trackerName === 'AniList'),
    );
  const firstOf = <T>(read: (item: (typeof links)[number]) => T) =>
    links.map(read).find(Boolean) || undefined;
  const chapters = await getChapterNumbers(novel.id);
  const lastRead = getLastReadNumber(chapters);
  const readDays = chapters
    .filter(chapter => !chapter.unread && chapter.readTime)
    .map(chapter => String(chapter.readTime).slice(0, 10))
    .filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day))
    .sort();
  const isFinished =
    chapters.length > 0 &&
    chapters.every(chapter => !chapter.unread) &&
    releaseStatuses[novel.status ?? ''] === 'finished';
  const hasRead = chapters.some(chapter => !chapter.unread);
  const status =
    firstOf(({ link }) => entryStatuses[link.status]) ??
    (isFinished ? 'completed' : hasRead ? 'current' : 'planning');
  const aniListFormat = getTrackerAuths().AniList?.meta?.scoreFormat;
  return {
    status,
    chapter:
      Math.max(firstOf(({ link }) => link.progress) ?? 0, lastRead) ||
      undefined,
    score: firstOf(({ trackerName, link }) =>
      toScore100(trackerName, link.score, aniListFormat),
    ),
    startedOn: firstOf(({ link }) => link.startedOn) ?? readDays[0],
    finishedOn:
      firstOf(({ link }) => link.finishedOn) ??
      (status === 'completed' ? readDays.at(-1) : undefined),
  };
};

const toCandidate = (
  entry: AzitEntry & { their_name?: string },
  auth: AzitAuth,
): AzitCandidate => ({
  id: entry.media_id,
  title: entry.title,
  coverImage: absoluteUrl(entry.cover_url, auth.meta!.server),
  type: entry.type,
  status: entry.status,
  progress: entry.progress?.chapter ?? 0,
  theirName: entry.their_name,
});

const getPlugin = (pluginId: string) =>
  (
    require('@plugins/pluginManager') as typeof import('@plugins/pluginManager')
  ).getPlugin(pluginId);

/** What "Create in Azit" would make of a novel. Nothing is saved. */
export const prepareCreation = async (
  auth: AzitAuth,
  novel: NovelInfo,
  title = novel.name,
): Promise<AzitCreateDraft> => {
  const { novelUrl, siteName } = getNovelPage(novel);
  const html = novelUrl ? await fetchText(novelUrl).catch(() => '') : '';
  const aniListId = Number(
    getLinks({ novelId: novel.id, trackerName: 'AniList' })[0]?.link.id,
  );
  const releaseStatus = releaseStatuses[novel.status ?? ''];
  const entry = await getEntry(novel);
  const lastChapter = Math.max(
    0,
    ...(await getChapterNumbers(novel.id)).map(getTrackNumber),
  );
  const authors = [
    ...new Set([...toList(novel.author), ...toList(novel.artist)]),
  ].slice(0, 20);
  const request = {
    // A novel imported from a file has no page.
    url: novelUrl ?? `lnreader://local/${Date.now()}`,
    kind: 'novel',
    // The name typed in the search wins over the page's; the novel's does not.
    title: title !== novel.name ? title : undefined,
    fallback_title: novel.name,
    source_html: html.slice(0, MAX_PAGE_LENGTH),
    anilist_id: aniListId || undefined,
    known: {
      description: novel.summary?.slice(0, 20_000) || undefined,
      authors,
      genres: toList(novel.genres).slice(0, 50),
      release_status: releaseStatus,
      // Of a novel still being written, it is only the last one out.
      total:
        releaseStatus === 'finished'
          ? Math.ceil(lastChapter) || undefined
          : undefined,
      cover_url: /^https?:/.test(novel.cover ?? '') ? novel.cover : undefined,
    },
  };
  const preview = await callAzit<PagePreview>(
    auth,
    'POST',
    '/api/tracking/page/preview',
    request,
  );

  const covers = [
    ...new Set(
      [novel.cover, preview.cover_url].filter((cover): cover is string =>
        /^(https?|file|content):/.test(cover ?? ''),
      ),
    ),
  ];
  return {
    form: {
      title: preview.title,
      altTitles: preview.alt_titles,
      cover: covers[0],
      // The app's texts were read by a plugin made for that site.
      description: novel.summary || preview.description || '',
      authors: authors.length ? authors : preview.authors,
      genres: toList(novel.genres).length
        ? toList(novel.genres)
        : preview.genres,
      releaseStatus: releaseStatus ?? preview.release_status ?? undefined,
      total: preview.total ?? undefined,
      ...entry,
    },
    covers,
    existing: preview.existing
      ? toCandidate(preview.existing, auth)
      : undefined,
    similar: preview.similar.map(item => toCandidate(item, auth)),
    pageUrl: novelUrl,
    siteName,
    request,
  };
};

/** The titles close to a name typed in the form. */
export const findCandidates = async (
  auth: AzitAuth,
  draft: AzitCreateDraft,
  title: string,
): Promise<Pick<AzitCreateDraft, 'existing' | 'similar'>> => {
  const preview = await callAzit<PagePreview>(
    auth,
    'POST',
    '/api/tracking/page/preview',
    { ...draft.request, title: title.trim() },
  );
  return {
    existing: preview.existing
      ? toCandidate(preview.existing, auth)
      : undefined,
    similar: preview.similar.map(item => toCandidate(item, auth)),
  };
};

const IMAGE_TYPES: [RegExp, string, string][] = [
  [/^\/9j\//, 'image/jpeg', 'jpg'],
  [/^iVBORw0KGgo/, 'image/png', 'png'],
  [/^R0lGOD/, 'image/gif', 'gif'],
  [/^UklGR/, 'image/webp', 'webp'],
  [/^.{5,6}(?:Z0eX|ZnR5)/, 'image/avif', 'avif'],
];

/** What a file really is: a site's ".jpg" is often a webp, and an error page no picture at all. */
export const getImageType = (base64Start: string) => {
  const found = IMAGE_TYPES.find(([start]) => start.test(base64Start));
  return found && { mimeType: found[1], extension: found[2] };
};

/** Sends the cover as a file. Undefined when it can't be read: Azit then tries its address itself. */
export const uploadCover = async (
  auth: AzitAuth,
  novel: Pick<NovelInfo, 'pluginId'>,
  cover: string | undefined,
): Promise<number | undefined> => {
  if (!cover) {
    return undefined;
  }
  let downloaded: string | undefined;
  try {
    let uri = cover;
    if (/^https?:/i.test(cover)) {
      downloaded = `${cacheDirectory}azit-cover-${Date.now()}`;
      await downloadFile(
        cover,
        downloaded.replace(/^file:\/\//, ''),
        getPlugin(novel.pluginId)?.imageRequestInit,
      );
      uri = downloaded;
    }
    // A cover replaced by hand carries "?<time>" to be read again.
    uri = uri.startsWith('file:') ? uri.split('?')[0] : uri;
    const start = await readAsStringAsync(uri, {
      encoding: EncodingType.Base64,
      position: 0,
      length: 24,
    });
    const type = getImageType(start);
    if (!type) {
      return undefined;
    }
    const form = new FormData();
    // Expo's fetch reads the file through `bytes`: it refuses React Native's `uri`.
    form.append('file', {
      name: `cover.${type.extension}`,
      type: type.mimeType,
      bytes: () => new File(uri).bytes(),
    } as any);
    const image = await callAzit<{ id: number }>(
      auth,
      'POST',
      '/api/tracking/images',
      form,
    );
    return image.id;
  } catch {
    return undefined;
  } finally {
    if (downloaded) {
      deleteAsync(downloaded, { idempotent: true }).catch(() => undefined);
    }
  }
};

/**
 * Creates the title as the form shows it and links the novel to it, or links
 * it to `mediaId`, a title of Azit picked instead. Resolves to whether a title
 * was made: the same page or AniList id is never made twice.
 */
export const createInAzit = async (
  auth: AzitAuth,
  novel: NovelInfo,
  draft: AzitCreateDraft,
  form: AzitCreateForm,
  mediaId?: number,
): Promise<{ created: boolean; hasCover: boolean }> => {
  // A title of Azit keeps its own cover: only one that has none gets this one.
  const linked = [draft.existing, ...draft.similar].find(
    candidate => candidate?.id === mediaId,
  );
  const coverImageId =
    mediaId && (!linked || linked.coverImage)
      ? undefined
      : await uploadCover(auth, novel, form.cover);
  const entry = await callAzit<AzitEntry>(
    auth,
    'POST',
    '/api/tracking/page/create',
    {
      ...draft.request,
      title: form.title.trim(),
      type_slug: form.type,
      status: form.status,
      chapter: form.chapter,
      volume: form.volume,
      score: form.score,
      started_on: form.startedOn || undefined,
      finished_on: form.finishedOn || undefined,
      link_label: draft.siteName,
      cover_image_id: coverImageId,
      ...(mediaId
        ? { media_id: mediaId }
        : {
            force_create: true,
            edited: {
              alt_titles: form.altTitles.slice(0, 60),
              description: form.description.slice(0, 20_000),
              authors: form.authors.slice(0, 20),
              genres: form.genres.slice(0, 50),
              release_status: form.releaseStatus,
              total: form.total,
              cover_url: /^https?:/.test(form.cover ?? '')
                ? form.cover
                : undefined,
            },
          }),
    },
  );
  saveLink(novel.id, 'Azit', toLink(entry, auth));
  return { created: !!entry.created, hasCover: !!entry.cover_url };
};
