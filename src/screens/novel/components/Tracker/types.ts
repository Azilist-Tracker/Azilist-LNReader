import { NovelInfo } from '@database/types';
import { ImageSourcePropType } from 'react-native';

import {
  SearchResult,
  UserListEntry,
  UserListStatus,
} from '@services/Trackers';
import { TrackerMetadata } from '@hooks/persisted/useTracker';

export type TrackedNovel = SearchResult & UserListEntry;

/** What an entry has besides its status, chapters and score. */
export type ValueField = 'volume' | 'startedOn' | 'finishedOn';

export interface BaseDialogProps {
  visible: boolean;
  onDismiss: () => void;
}

export interface TrackStatusDialogProps extends BaseDialogProps {
  tracker: TrackerMetadata;
  trackItem: TrackedNovel;
  onUpdateStatus: (status: UserListStatus) => void;
}

export interface TrackChaptersDialogProps extends BaseDialogProps {
  tracker: TrackerMetadata;
  trackItem: TrackedNovel;
  onUpdateChapters: (chapters: string) => void;
}

export interface TrackScoreDialogProps extends BaseDialogProps {
  tracker: TrackerMetadata;
  trackItem: TrackedNovel;
  onUpdateScore: (score: number) => void;
}

export interface TrackSearchDialogProps extends BaseDialogProps {
  tracker: TrackerMetadata;
  novelName: string;
  /** The novel being linked (Azilist: "Create in Azilist" fills the new title from it). */
  novel?: NovelInfo;
  onTrackNovel: (
    tracker: TrackerMetadata,
    novel: SearchResult,
  ) => Promise<unknown> | void;
}

export interface AddTrackingCardProps {
  /** The Azilist site it is for, when several are linked. */
  siteLabel?: string;
  icon: ImageSourcePropType;
  onPress: () => void;
}

export interface TrackedItemCardProps {
  siteLabel?: string;
  icon: ImageSourcePropType;
  tracker: TrackerMetadata;
  trackItem: TrackedNovel;
  onUntrack: () => void;
  onSetStatus: () => void;
  onSetChapters: () => void;
  onSetScore: () => void;
  /** Volumes and dates, for the trackers that have them. */
  onSetValue?: (field: ValueField) => void;
  onRefresh: () => void;
  onOpen?: () => void;
  /** Searches again, to link the novel to another title. */
  onChangeTitle: () => void;
  getStatus: (status: string) => string | undefined;
}

export interface ScoreSelectorProps {
  trackItem: TrackedNovel;
  onUpdateScore: (score: number) => void;
}

export interface AniListScoreSelectorProps extends ScoreSelectorProps {
  scoreFormat: string;
}

export type ScoreFormat =
  | 'POINT_100'
  | 'POINT_10_DECIMAL'
  | 'POINT_10'
  | 'POINT_5'
  | 'POINT_3';

export interface ScoreFormatting {
  count: number;
  label: (score: number) => string;
}
