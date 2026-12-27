import { NovelStatus } from '@plugins/types';

export interface NovelInfo {
  id: number;
  path: string;
  pluginId: string;
  name: string;
  cover?: string | null;
  summary?: string | null;
  author?: string | null;
  artist?: string | null;
  status?: NovelStatus | string | null;
  genres?: string | null;
  inLibrary?: boolean | null;
  isLocal?: boolean | null;
  totalPages?: number | null;
  /** 0 = not computed, > 0 = estimated days, < 0 = days set by the user. */
  fetchInterval?: number | null;
  /** Start of the local day the novel should next be checked for chapters. */
  nextUpdate?: string | null;
}

export interface DBNovelInfo extends NovelInfo {
  totalChapters: number | null;
  chaptersDownloaded: number | null;
  chaptersUnread: number | null;
  lastReadAt: string | null;
  lastUpdatedAt: string | null;
  /** JSON `DuplicateRule`, null when duplicate chapters are shown. */
  duplicateRule?: string | null;
}

export interface ChapterInfo {
  id: number;
  novelId: number;
  path: string;
  name: string;
  releaseTime?: string | null;
  readTime: string | null;
  bookmark: boolean | null;
  unread: boolean | null;
  isDownloaded: boolean | null;
  updatedTime: string | null;
  chapterNumber?: number | null;
  page: string | null;
  progress: number | null;
  position?: number | null;
  scanlator?: string | null;
  timeSpent: number | null;
  /** The number read in the name; -1 when it has none, null until read. */
  recognizedNumber?: number | null;
  /** Hidden by hand (selection menu, Hide). */
  hidden?: boolean | null;
  /** Hidden as the copy of another chapter with the same number. */
  duplicate?: boolean | null;
  /** From a translator group the novel's settings leave out. */
  excluded?: boolean | null;
  /** Chapter edition: what the chapter counts as instead of its own number. */
  editionVolume?: boolean | null;
  editionStart?: number | null;
  editionEnd?: number | null;
}

/** Which chapters of a novel its list shows, and the order they are read in. */
export interface ChapterView {
  excludedScanlators?: string[];
  /** Chapters hidden by hand are shown too. */
  showHidden?: boolean;
  /** Next and previous follow the chapter numbers instead of the source. */
  byNumber?: boolean;
  /** The chapter being read, for next and previous. */
  current?: ChapterInfo;
}

export interface DownloadedChapter extends ChapterInfo {
  pluginId: string;
  novelName: string;
  novelPath: string;
  novelCover: string | null;
}

export interface History extends ChapterInfo {
  inLibrary: boolean | null;
  pluginId: string;
  novelName: string;
  novelPath: string;
  novelCover: string | null;
  readTime: string | null;
}

export interface Update extends ChapterInfo {
  updatedTime: string | null;
  pluginId: string;
  novelName: string;
  novelPath: string;
  novelCover: string | null;
}

export interface UpdateOverview {
  inLibrary: boolean | null;
  novelId: number;
  pluginId: string;
  novelName: string;
  novelPath: string;
  updateDate: string;
  updatesPerDay: number;
  novelCover: string | null;
}

export interface Category {
  id: number;
  name: string;
  sort: number | null;
}

export interface NovelCategory {
  novelId: number;
  categoryId: number;
  pinned?: boolean;
}

export interface CCategory extends Category {
  novelsCount: number;
}

export interface LibraryStats {
  novelsCount?: number;
  chaptersCount?: number;
  chaptersRead?: number;
  chaptersUnread?: number;
  chaptersDownloaded?: number;
  sourcesCount?: number;
  genres?: Record<string, number>;
  status?: Record<string, number>;
  totalTimeSpent?: number;
  topNovelsByTimeSpent?: {
    id: number;
    pluginId: string;
    name: string;
    cover: string | null;
    timeSpent: number;
  }[];
  topCategoriesByTimeSpent?: {
    id: number;
    name: string;
    timeSpent: number;
  }[];
}

export interface BackupNovel extends NovelInfo {
  chapters: ChapterInfo[];
}

export interface RestoredNovelMapping {
  pluginId: string;
  backupNovelId: number;
  restoredNovelId: number;
  chapters: {
    backupChapterId: number;
    restoredChapterId: number;
  }[];
}

export interface BackupCategory extends Category {
  novelIds: number[];
  pinnedNovelIds?: number[];
}

export interface Repository {
  id: number;
  url: string;
  enabled: boolean;
}
