/**
 * Azilist (self-hosted): the novels read here are tracked in your own Azilist.
 *
 * Login is the site's address and a device token (Azilist -> Settings -> Devices, type "LNReader"). LNReader only ever
 * sends and reads novels: it says who it is (`X-Azit-App: lnreader`) and Azilist keeps it to novel types, so it never
 * touches the manga Komikku tracks (and Komikku never touches these novels).
 */
import { getString } from '@i18n/translations';
import type {
  AuthenticationResult,
  SearchResult,
  Tracker,
  UpdateContext,
  UserListEntry,
  UserListStatus,
} from './index';

/** What a login keeps of its site, besides the token. */
export type AzitAuthMeta = {
  /** The site's address, e.g. http://192.168.1.20:8080 */
  server: string;
  /** Scores are 0-100 in Azilist: shown like AniList's 10-point decimal format. */
  scoreFormat: 'POINT_10_DECIMAL';
  /** The site's own id, the same at every address. Older sites don't give it. */
  instanceId?: string;
  /** The account the token belongs to. */
  username?: string;
  /** The name the user gave the site, instead of its address. */
  label?: string;
  /** Turned off: nothing is sent to it nor read from it. */
  off?: boolean;
};
export type AzitAuth = AuthenticationResult<AzitAuthMeta>;

/** The id of the "Create in Azilist" search result. */
export const AZIT_CREATE_PREFIX = 'create:';
const API = '/api/v1';
const TIMEOUT_MS = 20_000;
/** What each title of a long list adds to that: a small server takes them one by one. */
const TIMEOUT_PER_TITLE_MS = 500;
/** The longest address Azilist takes: a longer one would refuse the whole list it is in. */
const MAX_URL_LENGTH = 1000;

export type AzitEntryStatus =
  | 'current'
  | 'planning'
  | 'completed'
  | 'paused'
  | 'dropped'
  | 'repeating';

export const toAzit: Record<UserListStatus, AzitEntryStatus> = {
  CURRENT: 'current',
  PLANNING: 'planning',
  COMPLETED: 'completed',
  DROPPED: 'dropped',
  PAUSED: 'paused',
  REPEATING: 'repeating',
};
export const fromAzit: Record<string, UserListStatus> = Object.fromEntries(
  Object.entries(toAzit).map(([key, value]) => [value, key as UserListStatus]),
);

/** Azilist answered, and refused. */
export class AzitError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'AzitError';
  }
}

/** `azit.local:8080/` -> `http://azit.local:8080` */
export function normalizeServer(address: string): string {
  const trimmed = address.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return trimmed;
  }
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

/** Azilist gives its own pictures as paths, used as they are. */
export const absoluteUrl = (url: string | null | undefined, server: string) =>
  !url ? '' : url.startsWith('/') ? `${server}${url}` : url;

const errorMessage = (status: number, detail: unknown) => {
  switch (status) {
    case 401:
      return getString('azit.errors.token');
    case 404:
      return getString('azit.errors.notFound');
    case 423:
      return getString('azit.errors.paused');
    default:
      return typeof detail === 'string'
        ? detail
        : getString('azit.errors.http', { status });
  }
};

/**
 * Asks a site, at an address of its API (`/entries`). A refusal is an `AzitError`; no answer is the error of `fetch`,
 * which tells the two apart (see `isOffline`).
 */
export async function callAzit<T>(
  auth: Pick<AzitAuth, 'accessToken' | 'meta'>,
  method: string,
  path: string,
  body?: unknown,
  titles = 0,
): Promise<T> {
  const controller = new AbortController();
  // A server that is off can leave a request hanging for minutes.
  const timer = setTimeout(
    () => controller.abort(),
    TIMEOUT_MS + titles * TIMEOUT_PER_TITLE_MS,
  );
  try {
    const isForm = body instanceof FormData;
    const response = await fetch(`${auth.meta!.server}${API}${path}`, {
      method,
      signal: controller.signal,
      headers: {
        'Authorization': `Bearer ${auth.accessToken}`,
        'Accept': 'application/json',
        'X-Azit-App': 'lnreader',
        ...(body !== undefined && !isForm
          ? { 'Content-Type': 'application/json' }
          : {}),
      },
      body:
        body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new AzitError(
        errorMessage(response.status, error?.detail),
        response.status,
      );
    }
    return response.status === 204 ? (undefined as T) : await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/** What a site says of a token. */
export const whoAmI = async (auth: Pick<AzitAuth, 'accessToken' | 'meta'>) => {
  const me = await callAzit<{
    ok?: boolean;
    username?: string | null;
    instance_id?: string | null;
  }>(auth, 'GET', '/devices/me');
  if (!me?.ok) {
    throw new Error(getString('azit.errors.token'));
  }
  return {
    ...(me.instance_id ? { instanceId: String(me.instance_id) } : {}),
    ...(me.username ? { username: me.username } : {}),
  };
};

/** "Test connection": the address and the token, before saving them. */
export async function authenticateWithCredentials(
  server: string,
  token: string,
): Promise<AzitAuth> {
  const auth = {
    accessToken: token.trim(),
    meta: {
      server: normalizeServer(server),
      scoreFormat: 'POINT_10_DECIMAL' as const,
    },
  };
  if (!auth.meta.server) {
    throw new Error(getString('azit.errors.noServer'));
  }
  const meta = { ...auth.meta, ...(await whoAmI(auth)) };
  // A device token does not expire: it works until it is revoked in Azilist.
  return { ...auth, meta, expiresAt: new Date(Date.UTC(2999, 0, 1)) };
}

/** A title as the tracking addresses of Azilist give it, with the user's entry. */
export type AzitEntry = {
  media_id: number;
  title: string;
  type: string;
  created?: boolean;
  in_library: boolean;
  status: string | null;
  progress: Record<string, number>;
  score: number | null;
  total: number | null;
  cover_url: string | null;
  started_on: string | null;
  finished_on: string | null;
  anilist_id?: number | null;
};

/** A title of Azilist's own search. */
type AzitMedia = {
  id: number;
  title: string;
  cover_url: string | null;
  unit_totals?: { chapter?: number | null } | null;
  entry?: { status: string } | null;
};

/** An Azilist entry as a link of the app. */
export const toLink = (
  entry: AzitEntry,
  auth: Pick<AzitAuth, 'meta'>,
): SearchResult & UserListEntry => ({
  id: entry.media_id,
  title: entry.title,
  coverImage: absoluteUrl(entry.cover_url, auth.meta!.server),
  status: (entry.status && fromAzit[entry.status]) || 'PLANNING',
  progress: entry.progress?.chapter ?? 0,
  volume: entry.progress?.volume ?? 0,
  score: entry.score ?? 0,
  totalChapters: entry.total ?? undefined,
  startedOn: entry.started_on,
  finishedOn: entry.finished_on,
  anilistId: entry.anilist_id ?? undefined,
});

/** Everything Azilist can find a title by. */
export type AzitTitleQuery = {
  title: string;
  anilist_id?: number;
  url?: string;
  home_url?: string;
};

/** The most titles looked for in one request. */
export const MAX_LOOKUPS = 200;

/**
 * The titles of the library these novels are, in their order, or null. Nothing
 * is written. `MAX_LOOKUPS` at most.
 */
export const lookupManyInAzit = async (
  auth: AzitAuth,
  queries: AzitTitleQuery[],
): Promise<(AzitEntry | null)[]> => {
  const { results } = await callAzit<{ results: (AzitEntry | null)[] }>(
    auth,
    'POST',
    '/media/lookup',
    {
      titles: queries.map(query => ({
        ...query,
        title: toTitle(query.title),
        url: fitUrl(query.url),
        home_url: fitUrl(query.home_url),
        kind: 'novel',
      })),
    },
    queries.length,
  );
  return results.map(entry => (entry?.media_id ? entry : null));
};

/** The same for one novel. */
export const lookupInAzit = async (auth: AzitAuth, query: AzitTitleQuery) =>
  (await lookupManyInAzit(auth, [query]))[0] ?? null;

/** The novels of the user's library there, whole or what changed `since`. */
export const readLibrary = async (
  auth: AzitAuth,
  {
    since,
    status,
    withIds,
  }: { since?: string; status?: AzitEntryStatus; withIds?: boolean },
) => {
  const entries: AzitEntry[] = [];
  let ids: number[] | undefined;
  let asOf: string | undefined;
  let next: number | null = null;
  do {
    const query = [
      'kinds=novel',
      status && `status=${status}`,
      since && `changed_since=${encodeURIComponent(since)}`,
      withIds && !asOf && 'with_ids=true',
      next && `after=${next}`,
    ]
      .filter(Boolean)
      .join('&');
    const part: {
      entries: AzitEntry[];
      next: number | null;
      as_of: string;
      media_ids: number[] | null;
    } = await callAzit(auth, 'GET', `/entries?${query}`);
    entries.push(...part.entries);
    ids ??= part.media_ids ?? undefined;
    // The first part's: what changes while the others are read is read again.
    asOf ??= part.as_of;
    next = part.next;
  } while (next);
  return { entries, ids, asOf };
};

const toTitle = (title: string | undefined) =>
  (title?.trim() || 'Novel').slice(0, 400);
const fitUrl = (url: string | undefined) =>
  url && url.length <= MAX_URL_LENGTH ? url : undefined;

/** The body of an update: a field left undefined is not sent, so it stays as it is. */
const toWrite = (
  id: number | string,
  payload: Partial<UserListEntry>,
  context: UpdateContext | undefined,
) => ({
  media_id: Number(id),
  title: toTitle(context?.title),
  kind: 'novel',
  create_if_missing: false,
  only_forward: !!context?.onlyForward,
  chapter: payload.progress,
  volume: payload.volume,
  status: payload.status && toAzit[payload.status],
  // 0 is no score at all.
  ...(payload.score === undefined
    ? {}
    : { score: Math.round(payload.score) || null }),
  ...(payload.startedOn === undefined
    ? {}
    : { started_on: payload.startedOn || null }),
  ...(payload.finishedOn === undefined
    ? {}
    : { finished_on: payload.finishedOn || null }),
  url: fitUrl(context?.chapterUrl),
  home_url: fitUrl(context?.novelUrl),
  link_label: context?.siteName?.slice(0, 100),
  made_at: context?.madeAt && new Date(context.madeAt).toISOString(),
});

/** The most changes in one request. */
export const MAX_CHANGES = 500;

type ChangeResult =
  | { ok: true; entry: AzitEntry }
  | { ok: false; error: string; status: number };

/** Changes in one request, each answered on its own. */
const sendChanges = async (auth: AzitAuth, changes: unknown[]) => {
  const { results } = await callAzit<{ results: ChangeResult[] }>(
    auth,
    'POST',
    '/entries',
    { changes },
    changes.length,
  );
  return results.map(result =>
    result.ok
      ? toLink(result.entry, auth)
      : new AzitError(errorMessage(result.status, result.error), result.status),
  );
};

const sendChange = async (auth: AzitAuth, change: unknown) => {
  const [answer] = await sendChanges(auth, [change]);
  if (answer instanceof Error) {
    throw answer;
  }
  return answer;
};

export const azitTracker: Tracker<AzitAuthMeta> = {
  // The login is a form (address + token), see `authenticateWithCredentials`.
  authenticate: () => Promise.reject(new Error(getString('azit.errors.token'))),
  revalidate: undefined,

  handleSearch: async (search, auth) => {
    const page = await callAzit<{ items: AzitMedia[] }>(
      auth,
      'GET',
      `/media?search=${encodeURIComponent(search)}&per_page=25`,
    );
    return [
      ...page.items.map(item => ({
        id: item.id,
        title: item.title,
        coverImage: absoluteUrl(item.cover_url, auth.meta!.server),
        totalChapters: item.unit_totals?.chapter || undefined,
        libraryStatus: (item.entry && fromAzit[item.entry.status]) ?? null,
      })),
      // Always last, even when a title matches: it may be the wrong one.
      {
        id: `${AZIT_CREATE_PREFIX}${search}`,
        title: getString('azit.create.searchResult', { name: search }),
        coverImage: '',
      },
    ];
  },

  getUserListEntry: async (id, auth) =>
    toLink(await callAzit<AzitEntry>(auth, 'GET', `/media/${id}/entry`), auth),

  linkEntry: async (id, auth) => {
    const entry = await callAzit<AzitEntry>(auth, 'GET', `/media/${id}/entry`);
    if (entry.in_library) {
      return toLink(entry, auth);
    }
    // In Azilist's catalogue but not in the library yet: picking it adds it.
    return sendChange(auth, {
      media_id: entry.media_id,
      title: entry.title,
      kind: 'novel',
      create_if_missing: true,
    });
  },

  updateUserListEntry: (id, payload, auth, context) =>
    sendChange(auth, toWrite(id, payload, context)),

  updateMany: (updates, auth) =>
    sendChanges(
      auth,
      updates.map(({ id, payload, context }) => toWrite(id, payload, context)),
    ),

  // The title stays in Azilist's catalogue.
  removeEntry: (id, auth) =>
    callAzit<void>(auth, 'DELETE', `/media/${id}/entry`),

  getReadingList: async auth => {
    const { entries } = await readLibrary(auth, { status: 'current' });
    return entries
      .map(entry => {
        const { id, title, coverImage, progress } = toLink(entry, auth);
        return { id: id!, title, coverImage, progress };
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  },

  getEntryUrl: (id, auth) => `${auth.meta!.server}/media/${id}`,
};
