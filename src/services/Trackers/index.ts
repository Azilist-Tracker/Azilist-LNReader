export type TrackerName =
  | 'AniList'
  | 'MyAnimeList'
  | 'MangaUpdates'
  | 'Kitsu'
  | AzitName;
/**
 * Every Azilist site is a tracker of its own, so its links, waiting list and
 * errors are its own too. The first one linked is `Azit`, the next ones
 * `Azit-<id of the site>` (see `azitSites.ts`).
 */
export type AzitName = 'Azit' | `Azit-${string}`;
/**
 * Normalized list status values.
 * Not all trackers will use all of these.
 * Trackers should remap them when getting/sending them to the server
 */
export type UserListStatus =
  | 'CURRENT'
  | 'PLANNING'
  | 'COMPLETED'
  | 'DROPPED'
  | 'PAUSED'
  | 'REPEATING';

export type AuthenticationResult<Meta = Record<string, any>> = {
  /** The token used to authenticate with the tracker's API */
  accessToken: string;
  /** A token used to refresh the access token. Not supported by all trackers */
  refreshToken?: string;
  /** The time at which the access token expires and must be refreshed if possible */
  expiresAt: Date;
  /** Used to store any needed additional metadata */
  meta?: Meta;
};

export type SearchResult = {
  /** The tracker's unique ID of this entry */
  id: string | number;
  /** The tracker's title of this entry */
  title: string;
  /** A link to the tracker's largest available image for this entry */
  coverImage: string;
  /** The total number of chapters for this entry which may not be available */
  totalChapters?: number;
  /** Its status in your list, null when it isn't there; for trackers that tell. */
  libraryStatus?: UserListStatus | null;
};

export type UserListEntry = {
  /** The tracker's ID, when linking changed it (a title just created in Azilist) */
  id?: number | string;
  /** The user's current reading status */
  status: UserListStatus;
  /** The user's current chapter progress */
  progress: number;
  /** The user's current score */
  score: number;
  /** The dates of the entry, `YYYY-MM-DD` (trackers that have them) */
  startedOn?: string | null;
  finishedOn?: string | null;
  /** Volumes read (trackers that have them) */
  volume?: number;
  /** The entry's number of chapters in all */
  totalChapters?: number;
  /** Its AniList id, when the tracker knows it (Azilist) */
  anilistId?: number;
};

/** A title the user is reading on a tracker. */
export type ReadingEntry = {
  id: number | string;
  title: string;
  coverImage: string;
  progress: number;
};

/** What an update is about, for the trackers that can use it. */
export type UpdateContext = {
  title: string;
  /** A chapter was read: the progress never goes back. */
  onlyForward?: boolean;
  /** When the change was made (Azilist): the newest one of each field wins. */
  madeAt?: number;
  /** The page of the chapter read, of its novel, and the name of their site. */
  chapterUrl?: string;
  novelUrl?: string;
  siteName?: string;
};

export type TrackerUpdate = {
  id: number | string;
  payload: Partial<UserListEntry>;
  context: UpdateContext;
};

export type Tracker<AuthMeta = any> = {
  /**
   * Handles the full flow of logging the user in.
   *
   * @returns User authentication credentials
   */
  authenticate: () => Promise<AuthenticationResult<AuthMeta>>;
  /**
   * Automated re-authentication for trackers that support it. If the tracker doesn't support it, the
   * authentication data will be removed, effectively logging the user out.
   *
   * @param auth The current authentication credentials.
   * @returns Refreshed authentication credentials.
   */
  revalidate?: (
    auth: AuthenticationResult<AuthMeta>,
  ) => Promise<AuthenticationResult<AuthMeta>>;

  /**
   * Searches the tracker and returns the results in a normalized format.
   *
   * @param search The search query
   * @param authentication The user's authentication credentials
   * @returns A normalized array of results from the tracker.
   */
  handleSearch: (
    search: string,
    authentication: AuthenticationResult<AuthMeta>,
  ) => Promise<SearchResult[]>;

  /**
   * Gets the user's list entry from the tracker service. If no list entry is found, it should
   * be created with relevant default values and those should be returned instead.
   *
   * @param id The tracker's unique ID
   * @param authentication The user's authentication credentials
   * @returns The user's list entry information
   */
  getUserListEntry: (
    id: number | string,
    authentication: AuthenticationResult<AuthMeta>,
  ) => Promise<UserListEntry>;

  /**
   * Converts the normalized list entry to the tracker's necessary format and submits it to the
   * tracker.
   *
   * @param id The tracker's unique ID
   * @param payload The list entry updates to send to the tracker
   * @param authentication The user's authentication credentials
   * @returns The updated list entry as determined by the tracker
   */
  updateUserListEntry: (
    id: number | string,
    payload: Partial<UserListEntry>,
    authentication: AuthenticationResult<AuthMeta>,
    context?: UpdateContext,
  ) => Promise<UserListEntry>;

  /** Links a title the user picked, adding it to their list when it is not. */
  linkEntry?: (
    id: number | string,
    authentication: AuthenticationResult<AuthMeta>,
  ) => Promise<UserListEntry>;

  /** Several updates in one request, each answered on its own. */
  updateMany?: (
    updates: TrackerUpdate[],
    authentication: AuthenticationResult<AuthMeta>,
  ) => Promise<(UserListEntry | Error)[]>;

  /** Removes the entry from the user's list on the tracker. */
  removeEntry?: (
    id: number | string,
    authentication: AuthenticationResult<AuthMeta>,
  ) => Promise<void>;

  /** The novels the user is reading there. */
  getReadingList?: (
    authentication: AuthenticationResult<AuthMeta>,
  ) => Promise<ReadingEntry[]>;

  /** The entry's page on the tracker's site. */
  getEntryUrl?: (
    id: number | string,
    authentication: AuthenticationResult<AuthMeta>,
  ) => string;
};
