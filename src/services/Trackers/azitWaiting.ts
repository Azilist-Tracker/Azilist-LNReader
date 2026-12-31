/**
 * What the Azilist sites were not sent yet, kept in MMKV: one item per series
 * and site, whatever is changed and how often. It holds the furthest chapter
 * read, and the last value of each field with the time it was changed.
 *
 * `azitSync.ts` sends it. Each time in an item is a change of its own there:
 * that way the newest change of each field wins, and only the chapters read
 * are "only forward".
 */
import { getErrorMessage } from '@utils/error';
import { getMMKVObject, MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import type {
  AzitName,
  TrackerName,
  UpdateContext,
  UserListEntry,
} from './index';
import { getLink, getLinks, isAzit, type TrackLink } from './trackLinks';

const ITEMS_KEY = 'AZIT_WAITING';
/** Where the versions before kept them: with the other trackers', or alone. */
const SHARED_KEY = 'TRACK_WAITING';
const FIRST_KEY = 'AZIT_QUEUE';

type Fields = Omit<
  Partial<UserListEntry>,
  'id' | 'totalChapters' | 'anilistId'
>;
type Timed<T> = { value: T; at: number };
type Pages = Pick<UpdateContext, 'chapterUrl' | 'novelUrl' | 'siteName'>;

export type AzitItem = {
  site: AzitName;
  /** The id of the title there. */
  mediaId: string;
  novelId: number;
  title: string;
  /** The last change of each field; `progress` only when set by hand. */
  fields: { [K in keyof Fields]?: Timed<Fields[K]> };
  /** The furthest chapter read since: it never takes the progress back. */
  read?: { progress: number; at: number } & Pages;
  /** Why it was not sent the last time, and when that was. */
  error?: string;
  failedAt?: number;
  /** The site gave no answer at all, as opposed to refusing it. */
  unanswered?: boolean;
};

/** The changes of an item made at one time. */
export type AzitPart = {
  at: number;
  payload: Partial<UserListEntry>;
  onlyForward: boolean;
  pages: Pages;
};

type Target = Pick<AzitItem, 'site' | 'novelId' | 'title'>;

const isOf = (item: AzitItem, site: AzitName, mediaId: string | number) =>
  item.site === site && item.mediaId === String(mediaId);

const timesOf = ({ fields, read }: AzitItem) => [
  ...Object.values(fields).map(field => field.at),
  ...(read ? [read.at] : []),
];

const save = (items: AzitItem[]) => {
  const kept = items.filter(item => timesOf(item).length);
  if (kept.length) {
    setMMKVObject(ITEMS_KEY, kept);
  } else {
    MMKVStorage.remove(ITEMS_KEY);
  }
};

// ---- what the versions before kept

type OldUpdate = {
  trackerName: TrackerName;
  novelId: number;
  title: string;
  payload: Partial<UserListEntry>;
  onlyForward: boolean;
  edited?: boolean;
  at: number;
  error?: string;
  failedAt?: number;
};

const fromOld = (
  { payload, onlyForward, edited, at, title, error, failedAt }: OldUpdate,
  item: Pick<AzitItem, 'site' | 'mediaId' | 'novelId'>,
): AzitItem => {
  const { progress, status, finishedOn, ...others } = payload;
  const isRead = onlyForward && progress !== undefined;
  // What was typed is not "only forward", as the chapter read with it is.
  const typedAt = isRead && edited ? at - 1 : at;
  const timed = (values: Partial<UserListEntry>, time: number) =>
    Object.fromEntries(
      Object.entries(values)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, { value, at: time }]),
    );
  return {
    ...item,
    title,
    fields: {
      ...timed(others, typedAt),
      ...timed({ status, finishedOn }, at),
      ...(isRead ? {} : timed({ progress }, at)),
    },
    ...(isRead ? { read: { progress, at } } : {}),
    error,
    failedAt,
  };
};

/** Nothing the installed version kept is lost: it becomes items once. */
export const takeOver = () => {
  const shared = getMMKVObject<OldUpdate[]>(SHARED_KEY) ?? [];
  const old = shared.filter(({ trackerName }) => isAzit(trackerName));
  const first =
    getMMKVObject<(OldUpdate & { mediaId: number })[]>(FIRST_KEY) ?? [];
  if (!old.length && !first.length) {
    return;
  }
  const links = first.length ? getLinks({ trackerName: 'Azit' }) : [];
  const taken = [
    ...first.flatMap(({ mediaId, ...update }) => {
      const link = links.find(({ link: { id } }) => Number(id) === mediaId);
      return link
        ? [
            fromOld(
              { ...update, onlyForward: true },
              {
                site: 'Azit',
                mediaId: String(mediaId),
                novelId: link.novelId,
              },
            ),
          ]
        : [];
    }),
    ...old.flatMap(update => {
      const site = update.trackerName as AzitName;
      const { novelId } = update;
      const id = getLink(novelId, site)?.id;
      return id === undefined
        ? []
        : [fromOld(update, { site, novelId, mediaId: String(id) })];
    }),
  ];
  const items = getMMKVObject<AzitItem[]>(ITEMS_KEY) ?? [];
  taken.forEach(item => {
    const index = items.findIndex(other =>
      isOf(other, item.site, item.mediaId),
    );
    if (index < 0) {
      items.push(item);
    } else {
      items[index] = join(items[index], item);
    }
  });
  save(items);
  const others = shared.filter(({ trackerName }) => !isAzit(trackerName));
  if (others.length) {
    setMMKVObject(SHARED_KEY, others);
  } else {
    MMKVStorage.remove(SHARED_KEY);
  }
  MMKVStorage.remove(FIRST_KEY);
};

/** Two items of one series: the newest change of each field, the furthest chapter. */
const join = (a: AzitItem, b: AzitItem): AzitItem => {
  const fields: Record<string, Timed<unknown>> = { ...a.fields };
  Object.entries(b.fields).forEach(([key, field]) => {
    if (!fields[key] || fields[key].at < field.at) {
      fields[key] = field;
    }
  });
  const read =
    (b.read?.progress ?? -1) > (a.read?.progress ?? -1) ? b.read : a.read;
  const typed = (fields as AzitItem['fields']).progress;
  return {
    ...a,
    fields: fields as AzitItem['fields'],
    // Chapters read before the progress was set by hand no longer count.
    read: read && typed && typed.at > read.at ? undefined : read,
  };
};

// ---- the items

/** Everything waiting, or what waits for a site. */
export const getAzitItems = (site?: AzitName): AzitItem[] => {
  takeOver();
  const items = getMMKVObject<AzitItem[]>(ITEMS_KEY) ?? [];
  return site ? items.filter(item => item.site === site) : items;
};

export const getAzitItem = (site: AzitName, mediaId: string | number) =>
  getAzitItems().find(item => isOf(item, site, mediaId));

/** Changes the item of a series, made when there is none, at a time of its own. */
const change = (
  { site, novelId, title }: Target,
  edit: (item: AzitItem, at: number) => AzitItem,
) => {
  const id = getLink(novelId, site)?.id;
  if (id === undefined) {
    return;
  }
  const items = getAzitItems();
  const index = items.findIndex(item => isOf(item, site, id));
  const before: AzitItem =
    index < 0
      ? { site, mediaId: String(id), novelId, title, fields: {} }
      : { ...items[index], novelId, title };
  const at = Math.max(Date.now(), ...timesOf(before).map(time => time + 1));
  items.splice(index < 0 ? items.length : index, 1, edit(before, at));
  save(items);
};

const withFields = (
  item: AzitItem,
  payload: Partial<UserListEntry>,
  at: number,
): AzitItem => ({
  ...item,
  fields: {
    ...item.fields,
    ...Object.fromEntries(
      Object.entries(payload)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, { value, at }]),
    ),
  },
});

/** A chapter was read, with the status it gives. One before the furthest changes nothing. */
export const addRead = (
  target: Target,
  { progress, ...payload }: Partial<UserListEntry> & { progress: number },
  pages: Pages,
) =>
  change(target, (item, at) =>
    progress <= Math.max(item.read?.progress ?? -1, progressByHand(item) ?? -1)
      ? item
      : {
          ...withFields(item, payload, at),
          read: { ...pages, progress, at },
        },
  );

const progressByHand = (item: AzitItem) => item.fields.progress?.value;

/** Fields changed by hand. A progress replaces the chapters read before, going back included. */
export const addEdit = (target: Target, payload: Partial<UserListEntry>) =>
  change(target, (item, at) => ({
    ...withFields(item, payload, at),
    read: payload.progress === undefined ? item.read : undefined,
  }));

/** The changes of an item, in the order they were made. */
export const getParts = (item: AzitItem): AzitPart[] =>
  [...new Set(timesOf(item))]
    .sort((a, b) => a - b)
    .map(at => {
      const read = item.read?.at === at ? item.read : undefined;
      const { chapterUrl, novelUrl, siteName } = read ?? {};
      return {
        at,
        payload: {
          ...Object.fromEntries(
            Object.entries(item.fields)
              .filter(([, field]) => field.at === at)
              .map(([key, field]) => [key, field.value]),
          ),
          ...(read ? { progress: read.progress } : {}),
        },
        onlyForward: !!read,
        pages: read ? { chapterUrl, novelUrl, siteName } : {},
      };
    });

/** The values an item gives its entry. */
export const getPayload = (item: AzitItem): Partial<UserListEntry> =>
  Object.assign({}, ...getParts(item).map(part => part.payload));

/** An entry as it is once what waits is sent: that wins over what a site says. */
export const withWaitingChanges = <T extends TrackLink>(
  site: AzitName,
  link: T,
): T => {
  const item = getAzitItem(site, link.id);
  if (!item) {
    return link;
  }
  const progress = Math.max(
    progressByHand(item) ?? link.progress,
    item.read?.progress ?? 0,
  );
  return { ...link, ...getPayload(item), progress };
};

/** The outcome of one try, for some items of a site. */
export type Outcome = {
  /** The parts that were taken, by title, with their time. */
  sent: { mediaId: string; at: number }[];
  /** Why the others were not. */
  failed: { mediaId: string; error: unknown; unanswered: boolean }[];
};

/** Takes out what was sent: what changed meanwhile has another time, and stays. */
export const recordOutcome = (site: AzitName, { sent, failed }: Outcome) => {
  const isSent = (item: AzitItem, at: number) =>
    sent.some(part => isOf(item, site, part.mediaId) && part.at === at);
  save(
    getAzitItems().map(item => {
      const failure = failed.find(({ mediaId }) => isOf(item, site, mediaId));
      const isTried =
        failure || sent.some(({ mediaId }) => isOf(item, site, mediaId));
      return {
        ...item,
        fields: Object.fromEntries(
          Object.entries(item.fields).filter(
            ([, field]) => !isSent(item, field.at),
          ),
        ),
        read: item.read && !isSent(item, item.read.at) ? item.read : undefined,
        ...(isTried
          ? {
              error: failure && getErrorMessage(failure.error),
              failedAt: failure && Date.now(),
              unanswered: failure?.unanswered || undefined,
            }
          : {}),
      };
    }),
  );
};

/** Drops the items of a site that `isDropped` picks. */
export const dropItems = (
  site: AzitName,
  isDropped: (item: AzitItem) => boolean,
) => {
  const items = getAzitItems();
  const kept = items.filter(item => item.site !== site || !isDropped(item));
  if (kept.length < items.length) {
    save(kept);
  }
};

/** A title merged into another one on the site has the id of that one. */
export const moveItem = (site: AzitName, from: string, to: string) => {
  if (from !== to) {
    save(
      getAzitItems().map(item =>
        isOf(item, site, from) ? { ...item, mediaId: to } : item,
      ),
    );
  }
};

// ---- what was read of each site's library

const LIBRARY_PREFIX = 'AZIT_LIBRARY_';

export type LibraryState = {
  /** What changed after this is asked the next time. */
  asOf?: string;
  /** When the library was last read, read whole, and compared by its ids. */
  readAt?: number;
  wholeAt?: number;
  idsAt?: number;
  /** The site could not be asked the last time. */
  failed?: boolean;
};

export const getLibraryState = (site: AzitName) =>
  getMMKVObject<LibraryState>(LIBRARY_PREFIX + site) ?? {};
export const setLibraryState = (site: AzitName, state: LibraryState) =>
  setMMKVObject(LIBRARY_PREFIX + site, state);

/** Another account, or a site linked again: its library is read whole. */
export const forgetLibrary = (site: AzitName) =>
  MMKVStorage.remove(LIBRARY_PREFIX + site);
