import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useMMKVListener } from 'react-native-mmkv';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';

import { Appbar, Button, EmptyView, SafeAreaView } from '@components';
import { getNovelById } from '@database/queries/NovelQueries';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { navigationRef } from '@navigators/ShareIntentHandler';
import type { WaitingUpdatesScreenProps } from '@navigators/types';
import { getTrackerLabel } from '@services/Trackers/azitSites';
import {
  flushAllWaiting,
  getWaiting,
  type WaitingUpdate,
} from '@services/Trackers/trackSync';
import { showToast } from '@utils/showToast';
import EntryRow from './EntryRow';

dayjs.extend(relativeTime);

const describe = ({ payload, trackerName, error, failedAt }: WaitingUpdate) =>
  [
    payload.progress === undefined
      ? getString('trackingScreen.waiting.change', {
          name: getTrackerLabel(trackerName),
        })
      : getString('trackingScreen.waiting.chapter', {
          chapter: payload.progress,
          name: getTrackerLabel(trackerName),
        }),
    failedAt
      ? getString('trackingScreen.waiting.failed', {
          time: dayjs(failedAt).fromNow(),
          error: error ?? '',
        })
      : (error ?? getString('trackingScreen.waiting.notTried')),
  ]
    .filter(Boolean)
    .join('\n');

/** The chapters read that a tracker could not receive yet, and why. */
const WaitingUpdatesScreen = ({ navigation }: WaitingUpdatesScreenProps) => {
  const theme = useTheme();
  const [waiting, setWaiting] = useState(getWaiting);
  const [sending, setSending] = useState(false);
  // They also go out on their own, as soon as a tracker answers.
  useMMKVListener(() => setWaiting(getWaiting()));

  const retry = async () => {
    setSending(true);
    try {
      await flushAllWaiting();
      if (getWaiting().length) {
        showToast(getString('trackingScreen.waiting.still'));
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView excludeTop>
      <Appbar
        title={getString('trackingScreen.waiting.title')}
        mode="small"
        handleGoBack={() => navigation.goBack()}
        theme={theme}
      />
      <FlatList
        data={waiting}
        keyExtractor={item => `${item.novelId}_${item.trackerName}`}
        ListEmptyComponent={
          <EmptyView
            description={getString('trackingScreen.waiting.none')}
            theme={theme}
          />
        }
        renderItem={({ item }) => {
          const novel = getNovelById(item.novelId);
          return (
            <EntryRow
              title={novel?.name ?? item.title}
              description={describe(item)}
              cover={novel?.cover}
              theme={theme}
              onPress={
                novel
                  ? () =>
                      navigationRef.navigate('ReaderStack', {
                        screen: 'Novel',
                        params: novel,
                      })
                  : undefined
              }
            />
          );
        }}
      />
      {waiting.length ? (
        <View style={styles.footer}>
          <Button
            mode="contained"
            loading={sending}
            disabled={sending}
            title={getString(
              sending
                ? 'trackingScreen.waiting.sending'
                : 'trackingScreen.waiting.retry',
            )}
            onPress={() => void retry()}
          />
        </View>
      ) : null}
    </SafeAreaView>
  );
};

export default WaitingUpdatesScreen;

const styles = StyleSheet.create({
  footer: { padding: 16 },
});
