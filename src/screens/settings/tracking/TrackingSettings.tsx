import { useState } from 'react';
import { useMMKVListener } from 'react-native-mmkv';

import { List, SwitchItem } from '@components';
import { getString } from '@i18n/translations';
import type { TrackerSettingsScreenProps } from '@navigators/types';
import { trackSettings } from '@services/Trackers/trackLinks';
import { getWaiting } from '@services/Trackers/trackSync';
import type { ThemeColors } from '@theme/types';

interface TrackingSettingsProps {
  theme: ThemeColors;
  navigation: TrackerSettingsScreenProps['navigation'];
}

/** The settings every tracker shares: progress, updates that wait, the library. */
const TrackingSettings = ({ theme, navigation }: TrackingSettingsProps) => {
  const [syncFromTrackers, setSyncFromTrackers] = useState(
    trackSettings.syncFromTrackers.get,
  );
  const [updateOnMarkRead, setUpdateOnMarkRead] = useState(
    trackSettings.updateOnMarkRead.get,
  );
  const [waitingCount, setWaitingCount] = useState(() => getWaiting().length);
  useMMKVListener(() => setWaitingCount(getWaiting().length));

  return (
    <>
      <List.SubHeader divided theme={theme}>
        {getString('trackingScreen.progress')}
      </List.SubHeader>
      <SwitchItem
        label={getString('trackingScreen.updateOnMarkRead')}
        description={getString('trackingScreen.updateOnMarkReadDescription')}
        value={updateOnMarkRead}
        theme={theme}
        onPress={() => {
          trackSettings.updateOnMarkRead.set(!updateOnMarkRead);
          setUpdateOnMarkRead(!updateOnMarkRead);
        }}
      />
      <SwitchItem
        label={getString('trackingScreen.syncFromTrackers')}
        description={getString('trackingScreen.syncFromTrackersDescription')}
        value={syncFromTrackers}
        theme={theme}
        onPress={() => {
          trackSettings.syncFromTrackers.set(!syncFromTrackers);
          setSyncFromTrackers(!syncFromTrackers);
        }}
      />
      <List.SubHeader divided theme={theme}>
        {getString('trackingScreen.waiting.group')}
      </List.SubHeader>
      <List.Item
        icon="cloud-upload-outline"
        title={getString('trackingScreen.waiting.title')}
        description={
          waitingCount
            ? getString('trackingScreen.waiting.count', { count: waitingCount })
            : getString('trackingScreen.waiting.description')
        }
        onPress={() => navigation.navigate('WaitingUpdates')}
        theme={theme}
      />
      <List.SubHeader divided theme={theme}>
        {getString('trackingScreen.library')}
      </List.SubHeader>
      <List.Item
        icon="link-variant-off"
        title={getString('trackingScreen.unlinked.title')}
        description={getString('trackingScreen.unlinked.description')}
        onPress={() => navigation.navigate('TrackerUnlinked')}
        theme={theme}
      />
      <List.Item
        icon="playlist-plus"
        title={getString('trackingScreen.readingList.title')}
        description={getString('trackingScreen.readingList.description')}
        onPress={() => navigation.navigate('ReadingList')}
        theme={theme}
      />
    </>
  );
};

export default TrackingSettings;
