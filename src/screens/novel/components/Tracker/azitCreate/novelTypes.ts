import { getString } from '@i18n/translations';
import type { AzitNovelType } from '@services/Trackers/azitCreate';

export const NOVEL_TYPES: AzitNovelType[] = [
  'novel',
  'light_novel',
  'web_novel',
];

/** A type this app does not know is shown as Azilist wrote it. */
export const getNovelTypeLabel = (type?: string | null) => {
  const known = NOVEL_TYPES.find(slug => slug === type);
  return known ? getString(`azit.create.types.${known}`) : type;
};
