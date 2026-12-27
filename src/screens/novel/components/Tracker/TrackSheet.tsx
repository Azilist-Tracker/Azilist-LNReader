import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { Portal } from 'react-native-paper';
import { showToast } from '@utils/showToast';

import BottomSheet, {
  BottomSheetRef,
} from '@components/BottomSheet/BottomSheet';
import { getTracker, useTracker, useTrackedNovel } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import type {
  SearchResult,
  TrackerName,
  UserListEntry,
  UserListStatus,
} from '@services/Trackers';
import { getAzitSites, getTrackerLabel } from '@services/Trackers/azitSites';
import { isAzit } from '@services/Trackers/trackLinks';
import { refreshLink } from '@services/Trackers/trackSync';
import { getErrorMessage } from '@utils/error';
import * as WebBrowser from 'expo-web-browser';
import { NovelInfo } from '@database/types';
import { TrackerMetadata } from '@hooks/persisted/useTracker';
import { getStatusLabel, getTrackerIcon } from './constants';
import { AddTrackingCard, TrackedItemCard } from './TrackerCards';
import TrackSearchDialog from './TrackSearchDialog';
import SetTrackStatusDialog from './SetTrackStatusDialog';
import SetTrackScoreDialog from './SetTrackScoreDialog';
import SetTrackChaptersDialog from './SetTrackChaptersDialog';
import SetTrackValueDialog from './SetTrackValueDialog';
import RemoveTrackDialog from './RemoveTrackDialog';
import { toNumberText } from './values';

interface TrackSheetProps {
  bottomSheetRef: React.RefObject<BottomSheetRef | null>;
  novel: NovelInfo;
  onLinked?: () => void;
}

type ValueField = 'volume' | 'startedOn' | 'finishedOn';
const VALUE_TITLES = {
  volume: 'trackingScreen.edit.volumes',
  startedOn: 'trackingScreen.edit.startedOn',
  finishedOn: 'trackingScreen.edit.finishedOn',
} as const;

const showTrackerError = (name: TrackerName, error: unknown) =>
  showToast(
    getString('trackingScreen.updateFailed', {
      name: getTrackerLabel(name),
      error: getErrorMessage(error),
    }),
  );

const getOpenEntry = ({ name, auth }: TrackerMetadata, id: string | number) => {
  const url = getTracker(name).getEntryUrl?.(id, auth);
  return url
    ? () => {
        WebBrowser.openBrowserAsync(url).catch(error =>
          showTrackerError(name, error),
        );
      }
    : undefined;
};

const TrackSheet: React.FC<TrackSheetProps> = ({
  bottomSheetRef,
  novel,
  onLinked,
}) => {
  const { getAuthenticatedTrackers } = useTracker();
  const {
    getTrackedNovel,
    isTrackedOn,
    trackNovelOn,
    untrackNovelFrom,
    updateTrackedNovel,
  } = useTrackedNovel(novel.id);

  const authenticatedTrackers = getAuthenticatedTrackers();
  const scrollRef = useRef<ScrollViewInstance>(null);

  const [activeTracker, setActiveTracker] = useState<TrackerMetadata | null>(
    null,
  );
  const [trackSearchDialog, setTrackSearchDialog] = useState(false);
  const [trackStatusDialog, setTrackStatusDialog] = useState(false);
  const [trackChaptersDialog, setTrackChaptersDialog] = useState(false);
  const [trackScoreDialog, setTrackScoreDialog] = useState(false);

  const closeBottomSheet = useCallback(() => {
    bottomSheetRef.current?.close();
  }, [bottomSheetRef]);

  const handleSetSearchTrackDialog = useCallback(
    (tracker: TrackerMetadata) => {
      closeBottomSheet();
      setActiveTracker(tracker);
      setTrackSearchDialog(true);
    },
    [closeBottomSheet],
  );

  const handleSetStatusDialog = useCallback(
    (tracker: TrackerMetadata) => {
      setActiveTracker(tracker);
      closeBottomSheet();
      setTrackStatusDialog(true);
    },
    [closeBottomSheet],
  );

  const handleSetChaptersDialog = useCallback(
    (tracker: TrackerMetadata) => {
      setActiveTracker(tracker);
      closeBottomSheet();
      setTrackChaptersDialog(true);
    },
    [closeBottomSheet],
  );

  const handleSetScoreDialog = useCallback(
    (tracker: TrackerMetadata) => {
      setActiveTracker(tracker);
      closeBottomSheet();
      setTrackScoreDialog(true);
    },
    [closeBottomSheet],
  );

  const handleDismissSearchDialog = useCallback(() => {
    setTrackSearchDialog(false);
    setActiveTracker(null);
  }, []);

  const handleDismissStatusDialog = useCallback(() => {
    setTrackStatusDialog(false);
    setActiveTracker(null);
  }, []);

  const handleDismissChaptersDialog = useCallback(() => {
    setTrackChaptersDialog(false);
    setActiveTracker(null);
  }, []);

  const handleDismissScoreDialog = useCallback(() => {
    setTrackScoreDialog(false);
    setActiveTracker(null);
  }, []);

  /** Nothing is silent: a tracker that refuses says why. */
  const update = useCallback(
    (changes: Partial<UserListEntry>) => {
      if (activeTracker) {
        updateTrackedNovel(activeTracker, changes).catch(error =>
          showTrackerError(activeTracker.name, error),
        );
      }
    },
    [activeTracker, updateTrackedNovel],
  );

  const updateTrackChapters = useCallback(
    (newChapters: string) => {
      const progress = Number(newChapters.replace(',', '.'));
      if (!newChapters.trim() || !(progress >= 0)) {
        showToast(getString('trackingScreen.edit.invalidNumber'));
        return;
      }
      update({ progress });
    },
    [update],
  );
  const updateTrackStatus = useCallback(
    (status: UserListStatus) => update({ status }),
    [update],
  );
  const updateTrackScore = useCallback(
    (score: number) => update({ score }),
    [update],
  );

  const [valueField, setValueField] = useState<ValueField>();
  const handleSetValueDialog = useCallback(
    (tracker: TrackerMetadata, field: ValueField) => {
      setActiveTracker(tracker);
      closeBottomSheet();
      setValueField(field);
    },
    [closeBottomSheet],
  );
  const handleDismissValueDialog = useCallback(() => {
    setValueField(undefined);
    setActiveTracker(null);
  }, []);
  const updateTrackValue = useCallback(
    (value: string) => {
      if (valueField === 'volume') {
        update({ volume: Number(value) || 0 });
      } else if (valueField) {
        update({ [valueField]: value || null });
      }
    },
    [update, valueField],
  );

  const [removeDialog, setRemoveDialog] = useState(false);
  const handleRemoveDialog = useCallback(
    (tracker: TrackerMetadata) => {
      setActiveTracker(tracker);
      closeBottomSheet();
      setRemoveDialog(true);
    },
    [closeBottomSheet],
  );
  const handleDismissRemoveDialog = useCallback(() => {
    setRemoveDialog(false);
    setActiveTracker(null);
  }, []);

  const refresh = useCallback(
    (trackerName: TrackerName) => {
      refreshLink(novel.id, trackerName).then(
        () =>
          showToast(
            getString('trackingScreen.edit.refreshed', {
              name: getTrackerLabel(trackerName),
            }),
          ),
        error => showTrackerError(trackerName, error),
      );
    },
    [novel.id],
  );

  /** Linking reads what was read there: the chapters follow at once. */
  const trackNovel = useCallback(
    async (tracker: TrackerMetadata, result: SearchResult) => {
      await trackNovelOn(tracker, result);
      onLinked?.();
    },
    [onLinked, trackNovelOn],
  );

  const snapPoints = useMemo(() => {
    const trackerCount = authenticatedTrackers.length;
    if (trackerCount === 0) return [130];

    // Azilist's card has a third row (volumes and dates).
    const totalHeight = authenticatedTrackers.reduce(
      (height, { name }) =>
        height + (!isTrackedOn(name) ? 90 : isAzit(name) ? 210 : 150),
      50,
    );

    return [Math.min(totalHeight, 600)]; // Cap at 600px
  }, [authenticatedTrackers, isTrackedOn]);
  const azitSites = getAzitSites();
  const getSiteLabel = (name: TrackerName) =>
    azitSites.length > 1
      ? azitSites.find(site => site.name === name)?.label
      : undefined;
  const activeTrackedNovel = activeTracker
    ? getTrackedNovel(activeTracker.name)
    : undefined;

  if (authenticatedTrackers.length === 0) {
    return null;
  }

  return (
    <>
      <BottomSheet
        bottomSheetRef={bottomSheetRef}
        snapPoints={snapPoints}
        scrollableRef={scrollRef}
      >
        <ScrollView ref={scrollRef} style={styles.contentContainer}>
          {authenticatedTrackers.map(tracker => {
            const trackerIcon = getTrackerIcon(tracker.name);
            const trackedNovel = getTrackedNovel(tracker.name);

            if (!trackerIcon) return null;

            return (
              <View key={tracker.name} style={styles.trackerCardContainer}>
                {!trackedNovel ? (
                  <AddTrackingCard
                    icon={trackerIcon}
                    siteLabel={getSiteLabel(tracker.name)}
                    onPress={() => handleSetSearchTrackDialog(tracker)}
                  />
                ) : (
                  <TrackedItemCard
                    onUntrack={() => handleRemoveDialog(tracker)}
                    onRefresh={() => refresh(tracker.name)}
                    onOpen={getOpenEntry(tracker, trackedNovel.id)}
                    onChangeTitle={() => handleSetSearchTrackDialog(tracker)}
                    onSetValue={
                      isAzit(tracker.name)
                        ? field => handleSetValueDialog(tracker, field)
                        : undefined
                    }
                    tracker={tracker}
                    icon={trackerIcon}
                    siteLabel={getSiteLabel(tracker.name)}
                    trackItem={trackedNovel}
                    onSetStatus={() => handleSetStatusDialog(tracker)}
                    onSetChapters={() => handleSetChaptersDialog(tracker)}
                    onSetScore={() => handleSetScoreDialog(tracker)}
                    getStatus={getStatusLabel}
                  />
                )}
              </View>
            );
          })}
        </ScrollView>
      </BottomSheet>
      <Portal>
        {activeTracker ? (
          <>
            {trackSearchDialog ? (
              <TrackSearchDialog
                tracker={activeTracker}
                onTrackNovel={trackNovel}
                visible
                onDismiss={handleDismissSearchDialog}
                novelName={novel.name}
                novel={novel}
              />
            ) : activeTrackedNovel ? (
              <>
                {trackStatusDialog ? (
                  <SetTrackStatusDialog
                    tracker={activeTracker}
                    trackItem={activeTrackedNovel}
                    visible
                    onDismiss={handleDismissStatusDialog}
                    onUpdateStatus={updateTrackStatus}
                  />
                ) : null}
                {trackChaptersDialog ? (
                  <SetTrackChaptersDialog
                    tracker={activeTracker}
                    trackItem={activeTrackedNovel}
                    visible
                    onDismiss={handleDismissChaptersDialog}
                    onUpdateChapters={updateTrackChapters}
                  />
                ) : null}
                {trackScoreDialog ? (
                  <SetTrackScoreDialog
                    tracker={activeTracker}
                    trackItem={activeTrackedNovel}
                    visible
                    onDismiss={handleDismissScoreDialog}
                    onUpdateScore={updateTrackScore}
                  />
                ) : null}
                {valueField ? (
                  <SetTrackValueDialog
                    title={getString(VALUE_TITLES[valueField])}
                    kind={valueField === 'volume' ? 'number' : 'date'}
                    value={
                      valueField === 'volume'
                        ? toNumberText(activeTrackedNovel.volume)
                        : (activeTrackedNovel[valueField] ?? '')
                    }
                    onDismiss={handleDismissValueDialog}
                    onSave={updateTrackValue}
                  />
                ) : null}
                {removeDialog ? (
                  <RemoveTrackDialog
                    trackerName={getTrackerLabel(activeTracker.name)}
                    title={activeTrackedNovel.title}
                    canRemoveRemote={
                      !!getTracker(activeTracker.name).removeEntry
                    }
                    onDismiss={handleDismissRemoveDialog}
                    onRemove={fromTracker => {
                      untrackNovelFrom(activeTracker.name, fromTracker).catch(
                        error => showTrackerError(activeTracker.name, error),
                      );
                    }}
                  />
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
      </Portal>
    </>
  );
};

export default TrackSheet;

const styles = StyleSheet.create({
  contentContainer: {
    flex: 1,
  },
  trackerCardContainer: {
    marginBottom: 8,
  },
});
