import React, { useCallback } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { IconButton } from 'react-native-paper';

import { NovelCoverImage } from '@components';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { getTrackerLabel } from '@services/Trackers/azitSites';
import { isAzit } from '@services/Trackers/trackLinks';
import {
  getAniListScoreFormatting,
  getKitsuScoreFormatting,
} from './constants';
import { AddTrackingCardProps, TrackedItemCardProps } from './types';

export const AddTrackingCard: React.FC<AddTrackingCardProps> = ({
  onPress,
  icon,
  siteLabel,
}) => {
  const theme = useTheme();

  return (
    <View style={styles.addCardContainer}>
      <Image source={icon} style={styles.trackerIcon} fadeDuration={0} />
      <View style={styles.addCardPressableContainer}>
        <Pressable
          style={styles.rippleContainer}
          android_ripple={{
            color: theme.rippleColor,
            borderless: true,
          }}
          onPress={onPress}
        >
          <Text style={[{ color: theme.primary }, styles.addTrackingText]}>
            {getString('trackingScreen.addTracking')}
            {siteLabel ? ` (${siteLabel})` : ''}
          </Text>
        </Pressable>
      </View>
    </View>
  );
};

const VALUES = [
  ['volume', 'trackingScreen.edit.volumes'],
  ['startedOn', 'trackingScreen.edit.startedOn'],
  ['finishedOn', 'trackingScreen.edit.finishedOn'],
] as const;

export const TrackedItemCard: React.FC<TrackedItemCardProps> = ({
  tracker,
  onUntrack,
  trackItem,
  onSetStatus,
  onSetChapters,
  onSetScore,
  onSetValue,
  onRefresh,
  onOpen,
  onChangeTitle,
  getStatus,
  icon,
  siteLabel,
}) => {
  const theme = useTheme();
  const borderColor = 'rgba(0, 0, 0, 0.12)';

  const renderScore = useCallback(() => {
    if (trackItem.score === 0) {
      return '-';
    }

    if (tracker.name === 'AniList' || isAzit(tracker.name)) {
      const formatting = getAniListScoreFormatting(
        tracker.auth.meta.scoreFormat,
        true,
      );
      return formatting.label(trackItem.score);
    }

    if (tracker.name === 'MangaUpdates') {
      /* Show decimal for MangaUpdates if it has decimal places */
      return Number.isInteger(trackItem.score)
        ? trackItem.score.toString()
        : trackItem.score.toFixed(1);
    }

    if (tracker.name === 'Kitsu') {
      return getKitsuScoreFormatting().label(trackItem.score);
    }

    return trackItem.score;
  }, [tracker, trackItem.score]);

  /** Azilist's card has two rows of values: each says what it is. */
  const label = (text: string) =>
    onSetValue ? (
      <Text style={[styles.valueLabel, { color: theme.outline }]}>{text}</Text>
    ) : null;

  const renderChapters = useCallback(() => {
    const total = trackItem.totalChapters ? trackItem.totalChapters : '-';
    return `${trackItem.progress}/${total}`;
  }, [trackItem.progress, trackItem.totalChapters]);

  return (
    <View style={[{ backgroundColor: theme.surface }, styles.cardContainer]}>
      <View style={[styles.titleContainer, { borderBottomColor: borderColor }]}>
        <Pressable
          accessibilityRole={onOpen ? 'button' : undefined}
          accessibilityLabel={getString('trackingScreen.edit.open', {
            name: getTrackerLabel(tracker.name),
          })}
          disabled={!onOpen}
          onPress={onOpen}
        >
          <Image source={icon} style={styles.trackerIcon} fadeDuration={0} />
        </Pressable>
        {onSetValue && trackItem.coverImage ? (
          <NovelCoverImage
            uri={trackItem.coverImage}
            theme={theme}
            iconSize={16}
            style={styles.cover}
          />
        ) : null}
        <View style={styles.listItemContainer}>
          <Pressable
            accessibilityRole="button"
            accessibilityHint={getString('trackingScreen.edit.changeTitle')}
            android_ripple={{ color: theme.rippleColor }}
            style={styles.title}
            onPress={onChangeTitle}
          >
            <Text
              style={[{ color: theme.onSurface }, styles.titleText]}
              numberOfLines={2}
            >
              {trackItem.title}
            </Text>
            {siteLabel ? (
              <Text
                numberOfLines={1}
                style={[styles.valueLabel, { color: theme.onSurfaceVariant }]}
              >
                {siteLabel}
              </Text>
            ) : null}
          </Pressable>
          <IconButton
            icon="refresh"
            accessibilityLabel={getString('trackingScreen.edit.refresh')}
            iconColor={theme.onSurfaceVariant}
            size={21}
            style={styles.iconButton}
            onPress={onRefresh}
          />
          {onOpen ? (
            <IconButton
              icon="open-in-new"
              accessibilityLabel={getString('trackingScreen.edit.open', {
                name: getTrackerLabel(tracker.name),
              })}
              iconColor={theme.onSurfaceVariant}
              size={21}
              style={styles.iconButton}
              onPress={onOpen}
            />
          ) : null}
          <IconButton
            icon="close"
            accessibilityLabel={getString('trackingScreen.remove.title')}
            style={styles.iconButton}
            iconColor={theme.onSurfaceVariant}
            size={21}
            onPress={onUntrack}
          />
        </View>
      </View>
      <View style={styles.trackedItemRow}>
        <Pressable
          style={[
            { borderRightColor: borderColor },
            styles.value,
            styles.listItemLeft,
          ]}
          android_ripple={{ color: theme.rippleColor }}
          onPress={onSetStatus}
        >
          {label(getString('trackingScreen.edit.status'))}
          <Text style={{ color: theme.onSurfaceVariant }}>
            {getStatus(trackItem.status)}
          </Text>
        </Pressable>
        <Pressable
          style={styles.value}
          android_ripple={{ color: theme.rippleColor }}
          onPress={onSetChapters}
        >
          {label(getString('trackingScreen.edit.chapters'))}
          <Text style={{ color: theme.onSurfaceVariant }}>
            {renderChapters()}
          </Text>
        </Pressable>
        <Pressable
          style={[
            { borderLeftColor: borderColor },
            styles.value,
            styles.listItemRight,
          ]}
          android_ripple={{ color: theme.rippleColor }}
          onPress={onSetScore}
        >
          {label(getString('trackingScreen.edit.score'))}
          <Text style={{ color: theme.onSurfaceVariant }}>{renderScore()}</Text>
        </Pressable>
      </View>
      {onSetValue ? (
        <View
          style={[styles.trackedItemRow, styles.valuesRow, { borderColor }]}
        >
          {VALUES.map(([field, label]) => (
            <Pressable
              key={field}
              style={styles.value}
              android_ripple={{ color: theme.rippleColor }}
              onPress={() => onSetValue(field)}
            >
              <Text style={[styles.valueLabel, { color: theme.outline }]}>
                {getString(label)}
              </Text>
              <Text style={{ color: theme.onSurfaceVariant }}>
                {trackItem[field] || getString('trackingScreen.edit.notSet')}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  addCardContainer: {
    alignItems: 'center',
    flexDirection: 'row',
    margin: 16,
  },
  addCardPressableContainer: {
    borderRadius: 4,
    flex: 1,
    flexDirection: 'row',
    marginHorizontal: 16,
    overflow: 'hidden',
  },
  addTrackingText: {
    textAlignVertical: 'center',
  },
  cardContainer: {
    borderRadius: 8,
    margin: 8,
  },
  cover: {
    borderRadius: 4,
    height: 48,
    marginStart: 8,
    width: 32,
  },
  iconButton: {
    margin: 0,
  },
  listItemContainer: {
    alignItems: 'center',
    borderTopRightRadius: 4,
    flex: 1,
    flexDirection: 'row',
  },
  listItemLeft: {
    borderBottomLeftRadius: 4,
    borderRightWidth: 1,
  },
  listItemRight: {
    borderBottomRightRadius: 4,
    borderLeftWidth: 1,
  },
  rippleContainer: {
    alignItems: 'center',
    flex: 1,
    paddingVertical: 8,
  },
  title: {
    alignSelf: 'stretch',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  titleText: {
    fontWeight: '500',
  },
  titleContainer: {
    alignItems: 'center',
    borderBottomWidth: 1,
    flexDirection: 'row',
    padding: 4,
  },
  trackedItemRow: {
    flexDirection: 'row',
    height: 50,
  },
  value: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  valueLabel: {
    fontSize: 12,
  },
  valuesRow: {
    borderTopWidth: 1,
  },
  trackerIcon: {
    borderRadius: 8,
    height: 40,
    width: 40,
  },
});
