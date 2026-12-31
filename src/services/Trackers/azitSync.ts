/**
 * Keeps the app and the Azilist sites in step with very few requests:
 *
 * - what changed here (`azitWaiting.ts`) goes out as one list: when the reader
 *   is left, half a minute after the last change, and when the app opens or
 *   the site answers again;
 * - what changed there is read in one request when the app opens, for every
 *   novel, instead of asking novel by novel.
 *
 * Each site is asked on its own: one that is down holds none of the others back.
 */
import { getTracker } from '@hooks/persisted/useTracker';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import {
  type AzitAuth,
  AzitError,
  MAX_CHANGES,
  readLibrary as readSiteLibrary,
  toLink,
} from './azit';
import { getTrackerLabel } from './azitSites';
import {
  type AzitItem,
  type AzitPart,
  dropItems,
  getAzitItem,
  getAzitItems,
  getLibraryState,
  getParts,
  moveItem,
  type Outcome,
  recordOutcome,
  setLibraryState,
  withWaitingChanges,
} from './azitWaiting';
import type { AzitName, TrackerUpdate, UserListEntry } from './index';
import {
  getAzitNames,
  getLink,
  getLinks,
  getTrackerAuths,
  removeLink,
  saveLink,
} from './trackLinks';
import { announceSent, isOffline } from './waitingUpdates';

const SEND_AFTER_MS = 30_000;
/** Time for the last chapter read to be noted before the list goes. */
const SEND_AFTER_READER_MS = 500;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const getAuth = (site: AzitName) =>
  getTrackerAuths()[site] as AzitAuth | undefined;

/**
 * A site does one thing at a time: an answer asked before a change was sent
 * would otherwise bring back what was there before it.
 */
const turns = new Map<AzitName, Promise<unknown>>();
const inTurn = <T>(site: AzitName, task: () => Promise<T>): Promise<T> => {
  const run = (turns.get(site) ?? Promise.resolve()).then(task);
  turns.set(
    site,
    run.catch(() => undefined),
  );
  return run;
};

// ---- sending

type Job = { item: AzitItem; part: AzitPart };

const toUpdate = ({ item, part }: Job): TrackerUpdate => ({
  id: item.mediaId,
  payload: part.payload,
  context: {
    title: item.title,
    onlyForward: part.onlyForward,
    madeAt: part.at,
    ...part.pages,
  },
});

/** No answer, whatever `fetch` calls it, as opposed to a refusal. */
const isUnanswered = (error: unknown) =>
  !(error instanceof AzitError) || isOffline(error);

/** This many changes that break a site on their own: it is the site that is broken. */
const MOST_BROKEN = 3;

/**
 * Sends a list, each change answered on its own. A site refuses the list whole
 * when it can't read one of its changes, or breaks on it: halves of it find
 * which one, so that the others still go.
 */
const ask = async (
  jobs: Job[],
  auth: AzitAuth,
  broken = { count: 0 },
): Promise<(UserListEntry | Error)[]> => {
  try {
    return await getTracker('Azit').updateMany!(jobs.map(toUpdate), auth);
  } catch (error) {
    if (
      !(error instanceof AzitError) ||
      ![400, 413, 422, 500].includes(error.status)
    ) {
      throw error;
    }
    if (jobs.length === 1) {
      if (error.status === 500 && ++broken.count >= MOST_BROKEN) {
        throw error;
      }
      return [error];
    }
    const half = Math.ceil(jobs.length / 2);
    return [
      ...(await ask(jobs.slice(0, half), auth, broken)),
      ...(await ask(jobs.slice(half), auth, broken)),
    ];
  }
};

/** Every link to a title follows what its site says, under what still waits. */
const saveEntry = (site: AzitName, mediaId: string, entry: UserListEntry) =>
  getLinks({ trackerName: site }).forEach(({ novelId, link }) => {
    if (String(link.id) !== mediaId) {
      return;
    }
    const updated = withWaitingChanges(site, { ...link, ...entry } as never);
    if (JSON.stringify(updated) !== JSON.stringify(link)) {
      saveLink(novelId, site, updated);
    }
  });

const sendItems = async (site: AzitName): Promise<number> => {
  const auth = getAuth(site);
  if (!auth) {
    return 0;
  }
  if (getAzitItems(site).length) {
    const linked = new Set(
      getLinks({ trackerName: site }).map(({ link }) => String(link.id)),
    );
    dropItems(site, item => !linked.has(item.mediaId)); // no longer tracked
  }
  const items = getAzitItems(site);
  const jobs = items.flatMap(item =>
    getParts(item).map(part => ({ item, part })),
  );
  let refusal: unknown;
  for (let start = 0; start < jobs.length; start += MAX_CHANGES) {
    const list = jobs.slice(start, start + MAX_CHANGES);
    const outcome: Outcome = { sent: [], failed: [] };
    const entries = new Map<string, UserListEntry>();
    let isStopped = false;
    try {
      const answers = await ask(list, auth);
      answers.forEach((answer, index) => {
        const { item, part } = list[index];
        const { mediaId } = item;
        if (answer instanceof Error) {
          outcome.failed.push({ mediaId, error: answer, unanswered: false });
        } else {
          outcome.sent.push({ mediaId, at: part.at });
          entries.set(mediaId, answer);
        }
      });
    } catch (error) {
      isStopped = true;
      const unanswered = isUnanswered(error);
      outcome.failed = jobs
        .slice(start)
        .map(({ item }) => ({ mediaId: item.mediaId, error, unanswered }));
    }
    recordOutcome(site, outcome);
    entries.forEach((entry, mediaId) => {
      moveItem(site, mediaId, String(entry.id ?? mediaId));
      saveEntry(site, mediaId, entry);
    });
    // The same refusal is not said again each time.
    refusal ??= outcome.failed.find(
      ({ mediaId, error, unanswered }) =>
        !unanswered &&
        items.find(item => item.mediaId === mediaId)?.error !==
          getErrorMessage(error),
    )?.error;
    if (isStopped) {
      break;
    }
  }
  if (refusal) {
    showToast(`${getTrackerLabel(site)}: ${getErrorMessage(refusal)}`);
  }
  const gone = items.filter(item => !getAzitItem(site, item.mediaId));
  // Sending what was just read is not news: only what had to wait is.
  announceSent(site, gone.filter(item => item.failedAt).length);
  return gone.length;
};

const asked = new Map<AzitName, Promise<number>>();

/**
 * Sends everything waiting for a site as one list. Resolves to how many series
 * were sent. Asked while a list is on its way, it goes right after it.
 */
export const sendToSite = (site: AzitName): Promise<number> => {
  const before = asked.get(site);
  if (before) {
    return before;
  }
  const run = inTurn(site, () => {
    asked.delete(site);
    return sendItems(site);
  });
  asked.set(site, run);
  return run;
};

let timer: ReturnType<typeof setTimeout> | undefined;
let isSoon = false;

/** Sends to every site that is on. Resolves to how many series were sent. */
export const sendToSites = async (): Promise<number> => {
  clearTimeout(timer);
  timer = undefined;
  isSoon = false;
  const waiting = new Set(getAzitItems().map(item => item.site));
  const sent = await Promise.all(
    getAzitNames()
      .filter(site => waiting.has(site))
      .map(sendToSite),
  );
  return sent.reduce((total, count) => total + count, 0);
};

const sendIn = (delay: number) => {
  clearTimeout(timer);
  timer = setTimeout(() => void sendToSites(), delay);
};

/** Something changed: it goes with what follows, once nothing did for a while. */
export const sendLater = () => {
  if (!isSoon) {
    sendIn(SEND_AFTER_MS);
  }
};

/** The reader was left: what was read there goes now. */
export const onReaderLeft = () => {
  isSoon = true;
  sendIn(SEND_AFTER_READER_MS);
};

// ---- reading

/** Novels a site did not have, not looked for again until something is new there. */
const missing = new Map<AzitName, Set<number>>();

export const isKnownMissing = (site: AzitName, novelId: number) =>
  !!missing.get(site)?.has(novelId);
export const noteMissing = (site: AzitName, novelId: number) =>
  missing.set(site, (missing.get(site) ?? new Set()).add(novelId));
export const forgetMissing = () => missing.clear();

/**
 * Titles that left the library. One merged into another still answers under
 * its old id, and its novel follows it; the others are unlinked, unless a
 * change waits for them.
 */
const followRemoved = async (
  site: AzitName,
  auth: AzitAuth,
  mediaIds: string[],
) => {
  for (const mediaId of mediaIds) {
    const entry = await getTracker('Azit')
      .getUserListEntry(mediaId, auth)
      .catch(error => {
        if (error instanceof AzitError && error.status === 404) {
          return undefined;
        }
        throw error;
      });
    if (entry && String(entry.id) !== mediaId) {
      moveItem(site, mediaId, String(entry.id));
      saveEntry(site, mediaId, entry);
    } else if (!getAzitItem(site, mediaId)) {
      getLinks({ trackerName: site })
        .filter(({ link }) => String(link.id) === mediaId)
        .forEach(({ novelId }) => removeLink(novelId, site));
    }
  }
};

const readChanges = async (site: AzitName): Promise<boolean> => {
  const auth = getAuth(site);
  const linked = new Set(
    getLinks({ trackerName: site }).map(({ link }) => String(link.id)),
  );
  if (!auth || !linked.size) {
    missing.delete(site);
    return !!auth;
  }
  const state = getLibraryState(site);
  const now = Date.now();
  // Now and then: read whole, for what a restored backup brought back.
  const isWhole = !state.asOf || now - (state.wholeAt ?? 0) > 7 * DAY;
  const withIds = now - (state.idsAt ?? 0) > DAY;
  try {
    const { entries, ids, asOf } = await readSiteLibrary(auth, {
      since: isWhole ? undefined : state.asOf,
      withIds,
    });
    entries.forEach(entry =>
      saveEntry(site, String(entry.media_id), toLink(entry, auth)),
    );
    if (entries.some(entry => !linked.has(String(entry.media_id)))) {
      missing.delete(site);
    }
    if (ids) {
      const there = new Set(ids.map(String));
      await followRemoved(
        site,
        auth,
        [...linked].filter(id => !there.has(id)),
      );
    }
    setLibraryState(site, {
      asOf,
      readAt: now,
      wholeAt: isWhole ? now : state.wholeAt,
      idsAt: ids ? now : state.idsAt,
    });
    return true;
  } catch (error) {
    // A site that refuses (a revoked token) is not asked again every minute.
    setLibraryState(site, { ...state, failed: isUnanswered(error) });
    return false;
  }
};

/**
 * Reads what changed on a site, unless it was done less than `maxAge` ago.
 * Resolves to whether the links are up to date.
 */
export const readSite = (site: AzitName, maxAge: number): Promise<boolean> =>
  inTurn(site, async () => {
    const { readAt = 0, failed } = getLibraryState(site);
    const age = Date.now() - readAt;
    return !failed && age >= 0 && age < maxAge ? true : readChanges(site);
  });

/** What a novel being opened can do with, before its site is asked again. */
export const OPENED_NOVEL_MAX_AGE = 10 * MINUTE;

const syncSite = async (site: AzitName) => {
  await sendToSite(site);
  // A site that did not take the list does not give its own either.
  if (!getAzitItems(site).some(item => item.unanswered)) {
    await readSite(site, MINUTE);
  }
};

/** The app opens or comes back: what waits is sent, then what changed is read. */
export const syncSites = () => {
  void sendToSites(); // the same lists as below: nothing is left for later
  return Promise.all(getAzitNames().map(syncSite));
};

/** Asks again the sites that gave no answer, and only those. */
export const retrySites = () =>
  Promise.all(
    getAzitNames()
      .filter(
        site =>
          getLibraryState(site).failed ||
          getAzitItems(site).some(item => item.unanswered),
      )
      .map(syncSite),
  );

/** Reads the entry of one novel again, when the user asks for it. */
export const refreshEntry = async (novelId: number, site: AzitName) => {
  await inTurn(site, async () => {
    const auth = getAuth(site);
    const link = getLink(novelId, site);
    if (auth && link) {
      const entry = await getTracker(site).getUserListEntry(link.id, auth);
      saveEntry(site, String(link.id), entry);
    }
  });
};
