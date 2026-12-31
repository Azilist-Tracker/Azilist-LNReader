/**
 * Links the novels of the library to the titles Azilist has for them, looked for
 * together in as few requests as each site allows. Linking only: nothing is created nor changed in Azilist or
 * on AniList.
 */
import { getLibraryNovelsFromDb } from '@database/queries/LibraryQueries';
import { getString } from '@i18n/translations';
import type {
  LinkAzitData,
  TaskProgressUpdater,
} from '@services/backgroundTasks/contracts';
import { setMMKVObject } from '@utils/mmkv/mmkv';
import { MAX_LOOKUPS } from './azit';
import { getTrackerLabel } from './azitSites';
import { getAzitNames, isLinked } from './trackLinks';
import { findManyInAzit, isOffline, unlinkNovel } from './trackSync';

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
 * The background task `LINK_AZIT`. The report is saved after each request, so it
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
    for (let start = 0; start < novels.length; start += MAX_LOOKUPS) {
      const asked = novels.slice(start, start + MAX_LOOKUPS);
      setMeta(meta => ({
        ...meta,
        isRunning: true,
        progress: done / total,
        progressText: asked[0].name,
      }));
      try {
        const results = await findManyInAzit(
          asked.map(novel => novel.id),
          name,
        );
        for (const [index, novel] of asked.entries()) {
          if (results[index] === 'linked') {
            report.linked++;
          } else if (results[index] === 'missing') {
            report.missing.push({ id: novel.id, name: novel.name });
          }
          await onAnswer(novel.id, results[index] === 'linked');
        }
      } catch (error) {
        report.failed.push(
          ...asked.map(({ id, name: title }) => ({ id, name: title })),
        );
        if (isOffline(error)) {
          // Azilist is off: running it again goes on from here.
          done += novels.length - start - asked.length;
          throw error;
        }
      } finally {
        done += asked.length;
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
