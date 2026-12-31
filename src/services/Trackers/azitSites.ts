/**
 * The linked Azilist sites. Each one is a login of its own in `TRACKERS`, next to
 * the other trackers: the order of its keys is the user's order, and the first
 * site turned on is the main one, whose data the app shows.
 *
 * A site keeps its tracker name for good, as the novels' links are stored
 * under it with the ids of that site: another site never gets the name of one
 * that was disconnected.
 */
import { getString } from '@i18n/translations';
import { getMMKVObject, MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import {
  authenticateWithCredentials,
  type AzitAuth,
  type AzitAuthMeta,
  whoAmI,
} from './azit';
import { forgetLibrary } from './azitWaiting';
import type { AuthenticationResult, AzitName, TrackerName } from './index';
import { getAzitNames, isAzit, TRACKERS_KEY } from './trackLinks';

/** The sites disconnected, so that one linked again finds its novels. */
const PAST_SITES_KEY = 'AZIT_PAST_SITES';
const ACTIVE_TRACKER_KEY = 'ACTIVE_TRACKER';

type SiteId = Pick<AzitAuthMeta, 'server' | 'instanceId'>;
type Login = { name: TrackerName; auth: AuthenticationResult<any> };
type Logins = Partial<Record<TrackerName, Login>>;

/** A linked site, as the screens show it. */
export type AzitSite = {
  name: AzitName;
  auth: AzitAuth;
  /** The user's name for it, else its address. */
  label: string;
  isOn: boolean;
  isMain: boolean;
};

const readLogins = () => getMMKVObject<Logins>(TRACKERS_KEY) ?? {};
const saveLogins = (logins: Logins) => setMMKVObject(TRACKERS_KEY, logins);
const readPast = () =>
  getMMKVObject<Record<string, SiteId>>(PAST_SITES_KEY) ?? {};

/** The address without what does not tell two sites apart. */
export const comparableAddress = (server: string) => {
  const [, scheme = 'http', host, path] =
    /^(?:(https?):\/\/)?([^/]*)(.*)$/i.exec(server.trim()) ?? [];
  return (
    (host ?? '')
      .toLowerCase()
      .replace(scheme.toLowerCase() === 'https' ? /:443$/ : /:80$/, '') +
    (path ?? '').replace(/\/+$/, '')
  );
};

/** Their own ids tell; the addresses only when one of them has none. */
const isSameSite = (a: SiteId, b: SiteId) =>
  a.instanceId && b.instanceId
    ? a.instanceId === b.instanceId
    : comparableAddress(a.server) === comparableAddress(b.server);

const labelOf = (meta: Partial<AzitAuthMeta> | undefined) =>
  meta?.label || comparableAddress(meta?.server ?? '') || 'Azilist';

/** The linked sites, on or off, in the user's order. */
export const getAzitSites = (): AzitSite[] => {
  const [main] = getAzitNames();
  return Object.entries(readLogins()).flatMap(([name, login]) =>
    isAzit(name) && login
      ? [
          {
            name,
            auth: login.auth as AzitAuth,
            label: labelOf(login.auth.meta),
            isOn: !login.auth.meta?.off,
            isMain: name === main,
          },
        ]
      : [],
  );
};

/** How a tracker is called on screen: an Azilist site has its name once there are several. */
export const getTrackerLabel = (name: TrackerName): string => {
  if (!isAzit(name)) {
    return name;
  }
  const sites = getAzitSites();
  const site = sites.find(item => item.name === name);
  if (site) {
    return sites.length > 1 ? `Azilist (${site.label})` : 'Azilist';
  }
  const past = readPast()[name];
  return past && sites.length ? `Azilist (${labelOf(past)})` : 'Azilist';
};

/** Each site is linked once. */
const refuseTwice = (
  meta: SiteId,
  except?: AzitName,
  sites = getAzitSites(),
) => {
  const linked = sites.find(
    site => site.name !== except && isSameSite(site.auth.meta!, meta),
  );
  if (linked) {
    throw new Error(getString('azit.sites.twice', { name: linked.label }));
  }
};

/** The tracker name of a site: the one it had before, else `Azit` for the first one. */
const nameFor = (meta: SiteId): AzitName => {
  const past = readPast();
  const before = Object.keys(past).find(name => isSameSite(past[name], meta));
  if (before && isAzit(before)) {
    return before;
  }
  if (!past.Azit && !readLogins().Azit) {
    return 'Azit';
  }
  const id = meta.instanceId ?? comparableAddress(meta.server);
  return `Azit-${id.replace(/[^\w.-]/g, '_')}`;
};

/** Links a site, checked first. Resolves to its tracker name. */
export const addSite = async (
  server: string,
  token: string,
): Promise<AzitName> => {
  const auth = await authenticateWithCredentials(server, token);
  refuseTwice(auth.meta!);
  const name = nameFor(auth.meta!);
  saveLogins({ ...readLogins(), [name]: { name, auth } });
  forgetLibrary(name);
  const { [name]: _linkedAgain, ...past } = readPast();
  setMMKVObject(PAST_SITES_KEY, past);
  MMKVStorage.set(ACTIVE_TRACKER_KEY, name);
  return name;
};

const updateMeta = (name: AzitName, changes: Partial<AzitAuthMeta>) => {
  const logins = readLogins();
  const login = logins[name];
  if (login) {
    const auth = { ...login.auth, meta: { ...login.auth.meta, ...changes } };
    saveLogins({ ...logins, [name]: { ...login, auth } });
  }
};

/** An empty name shows the address again. */
export const renameSite = (name: AzitName, label: string) =>
  updateMeta(name, { label: label.trim() || undefined });

/** Turns a site on or off, unless it is the second address of one in use. */
export const turnSite = (name: AzitName, isOn: boolean) => {
  const sites = getAzitSites();
  const site = sites.find(item => item.name === name);
  if (isOn && site) {
    refuseTwice(
      site.auth.meta!,
      name,
      sites.filter(item => item.isOn),
    );
  }
  updateMeta(name, { off: isOn ? undefined : true });
};

/** Moves a site up (-1) or down (1). */
export const moveSite = (name: AzitName, step: -1 | 1) => {
  const names = getAzitSites().map(site => site.name);
  const from = names.indexOf(name);
  const to = from + step;
  if (from < 0 || to < 0 || to >= names.length) {
    return;
  }
  [names[from], names[to]] = [names[to], names[from]];
  const logins = readLogins();
  // The other trackers stay where they are.
  saveLogins(
    Object.fromEntries(
      (Object.keys(logins) as TrackerName[]).map(key => {
        const next = isAzit(key) ? names.shift()! : key;
        return [next, logins[next]];
      }),
    ),
  );
};

/** The links here would point to wrong titles on another site. */
const refuseAnother = (known: SiteId, found: Partial<SiteId>) => {
  if (
    known.instanceId &&
    found.instanceId &&
    known.instanceId !== found.instanceId
  ) {
    throw new Error(getString('azit.sites.another'));
  }
};

/** Tests a linked site. Resolves to the account it is linked to. */
export const testSite = async (name: AzitName) => {
  const site = getAzitSites().find(item => item.name === name);
  if (!site) {
    return undefined;
  }
  const meta = site.auth.meta!;
  const me = await whoAmI(site.auth);
  refuseAnother(meta, me);
  if (!meta.instanceId) {
    refuseTwice({ ...meta, ...me }, name);
  }
  updateMeta(name, me);
  return me.username;
};

/** Another address or token for the same site. An empty token keeps the one it has. */
export const changeSite = async (
  name: AzitName,
  server: string,
  token: string,
) => {
  const site = getAzitSites().find(item => item.name === name);
  if (!site) {
    return;
  }
  const auth = await authenticateWithCredentials(
    server,
    token.trim() || site.auth.accessToken,
  );
  refuseAnother(site.auth.meta!, auth.meta!);
  refuseTwice(auth.meta!, name);
  const logins = readLogins();
  if (logins[name]) {
    saveLogins({
      ...logins,
      [name]: {
        name,
        auth: { ...auth, meta: { ...logins[name].auth.meta, ...auth.meta } },
      },
    });
    forgetLibrary(name);
  }
};

/** Forgets a login. The novels keep their links to it, for when it is linked again. */
export const disconnectSite = (name: AzitName) => {
  const { [name]: login, ...logins } = readLogins();
  if (!login) {
    return;
  }
  const { server, instanceId, label } = login.auth.meta;
  setMMKVObject(PAST_SITES_KEY, {
    ...readPast(),
    [name]: { server, instanceId, label },
  });
  saveLogins(logins);
  if (MMKVStorage.getString(ACTIVE_TRACKER_KEY) === name) {
    const [next] = Object.keys(logins);
    if (next) {
      MMKVStorage.set(ACTIVE_TRACKER_KEY, next);
    } else {
      MMKVStorage.remove(ACTIVE_TRACKER_KEY);
    }
  }
};

/**
 * Asks the sites linked before Azilist gave its id for it. One that turns out to
 * be another one's second address is turned off: each site is used once.
 */
export const completeSites = async (): Promise<void> => {
  await Promise.all(
    getAzitSites()
      .filter(({ auth, isOn }) => isOn && !auth.meta?.instanceId)
      .map(async ({ name, auth }) => {
        const me = await whoAmI(auth).catch(() => undefined);
        if (!me?.instanceId) {
          return;
        }
        const isTwice = getAzitSites().some(
          site =>
            site.name !== name && site.auth.meta?.instanceId === me.instanceId,
        );
        updateMeta(name, { ...me, ...(isTwice ? { off: true } : {}) });
      }),
  );
};
