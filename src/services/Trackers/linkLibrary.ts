/**
 * Links the novels of the library to the titles Azilist has for them, one at a
 * time on each site. Linking only: nothing is created nor changed in Azilist or
 * on AniList.
 */
import { getLibraryNovelsFromDb } from '@database/queries/LibraryQueries';
import { getString } from '@i18n/translations';
import type {
  LinkAzitData,
  TaskProgressUpdater,
} from '@services/backgroundTasks/contracts';
import { setMMKVObject } from '@utils/mmkv/mmkv';
import { sleep } from '@utils/sleep';
import { getTrackerLabel } from './azitSites';
import type { AzitName } from './index';
import { getAzitNames, isLinked } from './trackLinks';
import { findInAzit, isOffline, unlinkNovel } from './trackSync';

/** Azilist is a small server: a library is not thrown at it at once. */
const PAUSE_MS = 750;
export const LINK_REPORT_KEY = 'AZIT_LINK_REPORT';

type NamedNovel = { id: number; name: string };
type SiteReport = {
  linked: number;
  /** Novels Azilist does not have, and those it could not be asked about. */
  missing: NamedNovel[];
  failed: NamedNovel[];
};
export type LinkReport = SiteReport & {
  at: number;
  /** The same for each site, when there are several. */
  sites?: (SiteReport & { name: string })[];
};

/**
 * The background task `LINK_AZIT`. The report is saved after each novel, so it
 * is there even when the task is stopped. Fails only when no site answers.
 */
export const linkLibraryToAzit = async (
  { fromAniList, unlinkAniList, site }: LinkAzitData,
  setMeta: TaskProgressUpdater,
): Promise<LinkReport> => {
  const library = (await getLibraryNovelsFromDb()).filter(
    novel => !fromAniList || isLinked(novel.id, 'AniList'),
  );
  const jobs = getAzitNames()
    .filter(name => !site || name === site)
    .map(name => ({
      name,
      novels: library.filter(novel => !isLinked(novel.id, name)),
      report: { linked: 0, missing: [], failed: [] } as SiteReport,
    }));
  const total = jobs.reduce((count, { novels }) => count + novels.length, 0);
  let done = 0;

  const getReport = (): LinkReport => ({
    at: Date.now(),
    linked: jobs.reduce((count, { report }) => count + report.linked, 0),
    missing: jobs.flatMap(({ report }) => report.missing),
    failed: jobs.flatMap(({ report }) => report.failed),
    ...(jobs.length > 1
      ? {
          sites: jobs.map(({ name, report }) => ({
            name: getTrackerLabel(name),
            ...report,
          })),
        }
      : {}),
  });

  /**
   * The sites still to ask about each novel: AniList is only unlinked after
   * the last one, as its id finds the title on every site.
   */
  const pending = new Map<number, { left: number; linked: boolean }>();
  jobs.forEach(({ novels }) =>
    novels.forEach(({ id }) =>
      pending.set(id, {
        left: (pending.get(id)?.left ?? 0) + 1,
        linked: false,
      }),
    ),
  );
  /** A site that could not answer may still need the AniList id: it is kept. */
  const onAnswer = async (id: number, isLinkedNow: boolean) => {
    const novel = pending.get(id)!;
    novel.left--;
    novel.linked ||= isLinkedNow;
    if (!novel.left && novel.linked && fromAniList && unlinkAniList) {
      await unlinkNovel(id, 'AniList');
    }
  };

  const linkTo = async ({ name, novels, report }: (typeof jobs)[number]) => {
    let unanswered = 0;
    for (const [index, novel] of novels.entries()) {
      const { id } = novel;
      setMeta(meta => ({
        ...meta,
        isRunning: true,
        progress: done / total,
        progressText: novel.name,
      }));
      if (index) {
        await sleep(PAUSE_MS);
      }
      try {
        const result = await find(id, name);
        unanswered = 0;
        if (result === 'linked') {
          report.linked++;
        } else if (result === 'missing') {
          report.missing.push({ id, name: novel.name });
        }
        await onAnswer(id, result === 'linked');
      } catch (error) {
        report.failed.push({ id, name: novel.name });
        unanswered = isOffline(error) ? unanswered + 1 : 0;
        if (unanswered >= 3) {
          // Azilist is off: running it again goes on from here.
          done += novels.length - index - 1;
          throw error;
        }
      } finally {
        done++;
        setMMKVObject(LINK_REPORT_KEY, getReport());
      }
    }
  };

  // A site that is off stops alone; the others go on.
  const results = await Promise.allSettled(jobs.map(linkTo));
  const report = getReport();
  setMMKVObject(LINK_REPORT_KEY, report);
  const stopped = results.find(result => result.status === 'rejected');
  if (stopped && results.every(result => result.status === 'rejected')) {
    throw stopped.reason;
  }
  setMeta(meta => ({
    ...meta,
    isRunning: false,
    progress: 1,
    completionText: getString('azit.link.summary', {
      linked: report.linked,
      missing: report.missing.length,
      failed: report.failed.length,
    }),
  }));
  return report;
};

const find = (novelId: number, name: AzitName) =>
  name === 'Azit' ? findInAzit(novelId) : findInAzit(novelId, name);
