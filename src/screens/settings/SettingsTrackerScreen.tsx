import { useState } from 'react';
import {
  Image,
  ImageSourcePropType,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useMMKVListener } from 'react-native-mmkv';
import { Provider } from 'react-native-paper';

import { getTracker, useTheme, useTracker } from '@hooks/persisted';
import {
  Appbar,
  ConfirmationDialog,
  List,
  SafeAreaView,
  SwitchItem,
} from '@components';
import { TrackerSettingsScreenProps } from '@navigators/types';
import { getString } from '@i18n/translations';
import TrackerLoginDialog from './components/TrackerLoginDialog';
import { authenticateWithCredentials as mangaUpdatesAuth } from '@services/Trackers/mangaUpdates';
import { authenticateWithCredentials as kitsuAuth } from '@services/Trackers/kitsu';
import { addSite, getAzitSites } from '@services/Trackers/azitSites';
import { getLinks, trackSettings } from '@services/Trackers/trackLinks';
import { forgetReadingList } from '@services/Trackers/readingList';
import { getWaiting } from '@services/Trackers/trackSync';
import type { TrackerName } from '@services/Trackers';
import { backgroundTasks } from '@services/backgroundTasks';
import AzitSettings from './tracking/AzitSettings';
import { showToast } from '@utils/showToast';

const TrackerLogo = ({ source }: { source: ImageSourcePropType }) => (
  <Image source={source} style={styles.trackerLogo} fadeDuration={0} />
);

const aniListLogo = (
  <TrackerLogo source={require('../../../assets/anilist.png')} />
);
const myAnimeListLogo = (
  <TrackerLogo source={require('../../../assets/mal.png')} />
);
const mangaUpdatesLogo = (
  <TrackerLogo source={require('../../../assets/mangaupdates.png')} />
);
const kitsuLogo = <TrackerLogo source={require('../../../assets/kitsu.png')} />;

const azitLogo = <TrackerLogo source={require('../../../assets/azit.png')} />;

const TrackerScreen = ({ navigation }: TrackerSettingsScreenProps) => {
  const theme = useTheme();
  const {
    isTrackerAuthenticated,
    setTracker,
    removeTracker,
    getTrackerAuth,
    getAuthenticatedTrackers,
  } = useTracker();
  const [syncFromTrackers, setSyncFromTrackers] = useState(
    trackSettings.syncFromTrackers.get,
  );
  const [updateOnMarkRead, setUpdateOnMarkRead] = useState(
    trackSettings.updateOnMarkRead.get,
  );
  const [waitingCount, setWaitingCount] = useState(() => getWaiting().length);
  const [azitSites, setAzitSites] = useState(getAzitSites);
  const isAzitUsed = azitSites.some(site => site.isOn);
  useMMKVListener(() => {
    setWaitingCount(getWaiting().length);
    setAzitSites(getAzitSites());
  });

  // Tracker Modal for logout confirmation
  const [logoutTrackerName, setLogoutTrackerName] = useState<string>('');
  const [visible, setVisible] = useState(false);
  const showModal = (trackerName: string) => {
    setLogoutTrackerName(trackerName);
    setVisible(true);
  };
  const hideModal = () => {
    setVisible(false);
    setLogoutTrackerName('');
  };

  // Credential-based Login Dialog (MangaUpdates, Kitsu)
  const [credentialLoginTracker, setCredentialLoginTracker] = useState<
    'MangaUpdates' | 'Kitsu' | 'Azit' | null
  >(null);
  const showCredentialLogin = (tracker: 'MangaUpdates' | 'Kitsu' | 'Azit') =>
    setCredentialLoginTracker(tracker);
  const hideCredentialLogin = () => setCredentialLoginTracker(null);

  const handleCredentialLogin = async (username: string, password: string) => {
    if (!credentialLoginTracker) {
      return;
    }

    try {
      let auth;
      if (credentialLoginTracker === 'MangaUpdates') {
        auth = await mangaUpdatesAuth(username, password);
      } else if (credentialLoginTracker === 'Kitsu') {
        auth = await kitsuAuth(username, password);
      } else if (credentialLoginTracker === 'Azit') {
        // The site's address and a device token (Azilist -> Settings -> Devices, type LNReader).
        const site = await addSite(username, password);
        hideCredentialLogin();
        showToast(getString('trackingScreen.loggedIn', { name: 'Azilist' }));
        // The novels Azilist already has link themselves, in the background.
        backgroundTasks.enqueue({
          name: 'LINK_AZIT',
          data: { fromAniList: false, unlinkAniList: false, site },
        });
        return;
      } else {
        throw new Error('Unknown tracker');
      }

      setTracker(credentialLoginTracker, auth);
      hideCredentialLogin();
      showToast(
        getString('trackingScreen.loggedIn', { name: credentialLoginTracker }),
      );
    } catch (error) {
      if (error instanceof Error) {
        throw error; /* Let the dialog handle the error display */
      }
      throw new Error(`Failed to authenticate with ${credentialLoginTracker}`);
    }
  };

  // oxlint-disable-next-line react/purity
  const now = Date.now();
  return (
    <SafeAreaView excludeTop>
      <Provider>
        <Appbar
          mode="small"
          title={getString('tracking')}
          handleGoBack={() => navigation.goBack()}
          theme={theme}
        />
        <ScrollView
          style={[{ backgroundColor: theme.background }, styles.flex1]}
          contentContainerStyle={styles.screenPadding}
        >
          <List.Section>
            <List.SubHeader theme={theme}>
              {getString('trackingScreen.services')}
            </List.SubHeader>
            <List.Item
              title="AniList"
              left={aniListLogo}
              right={isTrackerAuthenticated('AniList') ? 'check' : undefined}
              onPress={async () => {
                if (isTrackerAuthenticated('AniList')) {
                  showModal('AniList');
                } else {
                  const auth = await getTracker('AniList').authenticate();
                  if (auth) {
                    setTracker('AniList', auth);
                  }
                }
              }}
              theme={theme}
            />
            <List.Item
              title="MyAnimeList"
              left={myAnimeListLogo}
              right={
                isTrackerAuthenticated('MyAnimeList') ? 'check' : undefined
              }
              onPress={async () => {
                if (isTrackerAuthenticated('MyAnimeList')) {
                  showModal('MyAnimeList');
                } else {
                  const auth = await getTracker('MyAnimeList').authenticate();
                  if (auth) {
                    setTracker('MyAnimeList', auth);
                  }
                }
              }}
              theme={theme}
            />
            <List.Item
              title="MangaUpdates"
              left={mangaUpdatesLogo}
              right={
                isTrackerAuthenticated('MangaUpdates') ? 'check' : undefined
              }
              onPress={() => {
                if (isTrackerAuthenticated('MangaUpdates')) {
                  showModal('MangaUpdates');
                } else {
                  showCredentialLogin('MangaUpdates');
                }
              }}
              theme={theme}
            />
            <List.Item
              title="Kitsu"
              left={kitsuLogo}
              right={isTrackerAuthenticated('Kitsu') ? 'check' : undefined}
              onPress={() => {
                if (isTrackerAuthenticated('Kitsu')) {
                  showModal('Kitsu');
                } else {
                  showCredentialLogin('Kitsu');
                }
              }}
              theme={theme}
            />
            <List.Item
              title="Azilist"
              description={
                azitSites.length > 1
                  ? getString('azit.sites.count', {
                      count: azitSites.length,
                      names: azitSites.map(site => site.label).join(', '),
                    })
                  : azitSites.length && !isAzitUsed
                    ? getString('azit.sites.allOff')
                    : getString('azit.description')
              }
              left={azitLogo}
              right={isAzitUsed ? 'check' : undefined}
              onPress={() => {
                if (azitSites.length) {
                  navigation.navigate('AzitSites');
                } else {
                  showCredentialLogin('Azit');
                }
              }}
              theme={theme}
            />
            {getAuthenticatedTrackers().length ? (
              <>
                <List.SubHeader divided theme={theme}>
                  {getString('trackingScreen.progress')}
                </List.SubHeader>
                <SwitchItem
                  label={getString('trackingScreen.updateOnMarkRead')}
                  description={getString(
                    'trackingScreen.updateOnMarkReadDescription',
                  )}
                  value={updateOnMarkRead}
                  theme={theme}
                  onPress={() => {
                    trackSettings.updateOnMarkRead.set(!updateOnMarkRead);
                    setUpdateOnMarkRead(!updateOnMarkRead);
                  }}
                />
                <SwitchItem
                  label={getString('trackingScreen.syncFromTrackers')}
                  description={getString(
                    'trackingScreen.syncFromTrackersDescription',
                  )}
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
                      ? getString('trackingScreen.waiting.count', {
                          count: waitingCount,
                        })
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
                  description={getString(
                    'trackingScreen.readingList.description',
                  )}
                  onPress={() => navigation.navigate('ReadingList')}
                  theme={theme}
                />
              </>
            ) : null}
            {isAzitUsed ? (
              <AzitSettings
                theme={theme}
                hasAniList={getLinks({ trackerName: 'AniList' }).length > 0}
              />
            ) : null}
            <List.InfoItem
              title={getString('trackingScreen.info')}
              theme={theme}
            />
            {(isTrackerAuthenticated('MyAnimeList') &&
              getTrackerAuth('MyAnimeList')?.auth?.expiresAt &&
              getTrackerAuth('MyAnimeList')!.auth.expiresAt < new Date(now)) ||
            (isTrackerAuthenticated('Kitsu') &&
              getTrackerAuth('Kitsu')?.auth?.expiresAt &&
              getTrackerAuth('Kitsu')!.auth.expiresAt < new Date(now)) ? (
              <>
                <List.SubHeader divided theme={theme}>
                  {getString('common.settings')}
                </List.SubHeader>
                {isTrackerAuthenticated('MyAnimeList') &&
                  getTrackerAuth('MyAnimeList')?.auth?.expiresAt &&
                  getTrackerAuth('MyAnimeList')!.auth.expiresAt <
                    new Date(now) && (
                    <List.Item
                      title={
                        getString('trackingScreen.revalidate') + ' MyAnimeList'
                      }
                      onPress={async () => {
                        const trackerAuth = getTrackerAuth('MyAnimeList');
                        const revalidate =
                          getTracker('MyAnimeList')?.revalidate;
                        if (revalidate && trackerAuth) {
                          const auth = await revalidate(trackerAuth.auth);
                          setTracker('MyAnimeList', auth);
                        }
                      }}
                      theme={theme}
                    />
                  )}
                {isTrackerAuthenticated('Kitsu') &&
                  getTrackerAuth('Kitsu')?.auth?.expiresAt &&
                  getTrackerAuth('Kitsu')!.auth.expiresAt < new Date(now) && (
                    <List.Item
                      title={getString('trackingScreen.revalidate') + ' Kitsu'}
                      onPress={async () => {
                        const trackerAuth = getTrackerAuth('Kitsu');
                        const revalidate = getTracker('Kitsu')?.revalidate;
                        if (revalidate && trackerAuth) {
                          try {
                            const auth = await revalidate(trackerAuth.auth);
                            setTracker('Kitsu', auth);
                            showToast('Successfully refreshed Kitsu session');
                          } catch {
                            showToast(
                              'Failed to refresh Kitsu session. Please log in again.',
                            );
                            removeTracker('Kitsu');
                          }
                        }
                      }}
                      theme={theme}
                    />
                  )}
              </>
            ) : null}
          </List.Section>

          <ConfirmationDialog
            title={getString('common.logout')}
            message={getString('trackingScreen.logOutMessage', {
              name: logoutTrackerName,
            })}
            visible={visible}
            confirmLabel={getString('common.logout')}
            confirmTone="danger"
            onConfirm={() => {
              removeTracker(logoutTrackerName as TrackerName);
              forgetReadingList(logoutTrackerName as TrackerName);
              hideModal();
            }}
            onDismiss={hideModal}
          />
          <TrackerLoginDialog
            visible={credentialLoginTracker !== null}
            trackerName={credentialLoginTracker || ''}
            onDismiss={hideCredentialLogin}
            onSubmit={handleCredentialLogin}
            usernameLabel={
              credentialLoginTracker === 'Kitsu'
                ? 'Email'
                : credentialLoginTracker === 'Azit'
                  ? getString('azit.serverLabel')
                  : 'Username'
            }
            passwordLabel={
              credentialLoginTracker === 'Azit'
                ? getString('azit.tokenLabel')
                : 'Password'
            }
          />
        </ScrollView>
      </Provider>
    </SafeAreaView>
  );
};

export default TrackerScreen;

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  screenPadding: {
    paddingVertical: 8,
  },
  trackerLogo: {
    width: 32,
    height: 32,
    resizeMode: 'contain',
    borderRadius: 4,
  },
});
