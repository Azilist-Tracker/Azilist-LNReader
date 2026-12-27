import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMMKVListener } from 'react-native-mmkv';
import { Provider, TextInput } from 'react-native-paper';

import {
  Appbar,
  ConfirmationDialog,
  Dialog,
  List,
  SafeAreaView,
} from '@components';
import Switch from '@components/Switch/Switch';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import type { AzitSitesScreenProps } from '@navigators/types';
import { backgroundTasks } from '@services/backgroundTasks';
import type { AzitName } from '@services/Trackers';
import {
  addSite,
  type AzitSite,
  changeSite,
  comparableAddress,
  completeSites,
  disconnectSite,
  getAzitSites,
  moveSite,
  renameSite,
  testSite,
  turnSite,
} from '@services/Trackers/azitSites';
import { forgetReadingList } from '@services/Trackers/readingList';
import { getErrorMessage } from '@utils/error';
import { MMKVStorage } from '@utils/mmkv/mmkv';
import { showToast } from '@utils/showToast';
import TrackerLoginDialog from '../components/TrackerLoginDialog';

type Action = 'menu' | 'rename' | 'change' | 'disconnect';

const describe = (site: AzitSite, isOnlyOne: boolean) => {
  const { server = '', username, label } = site.auth.meta ?? {};
  return [
    site.isOn
      ? site.isMain && !isOnlyOne
        ? getString('azit.sites.main')
        : undefined
      : getString('azit.sites.off'),
    username,
    label ? comparableAddress(server) : undefined,
  ]
    .filter(Boolean)
    .join(' • ');
};

/** The linked Azilist sites: which ones are used, and in which order. */
const AzitSitesScreen = ({ navigation }: AzitSitesScreenProps) => {
  const theme = useTheme();
  const [sites, setSites] = useState(getAzitSites);
  useMMKVListener(() => setSites(getAzitSites()), MMKVStorage);
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<{ name: AzitName; action: Action }>();
  const [nameText, setNameText] = useState('');

  useEffect(() => {
    void completeSites();
  }, []);

  const site = sites.find(({ name }) => name === opened?.name);
  const index = site ? sites.indexOf(site) : -1;
  const close = () => setOpened(undefined);
  const show = (action: Action) =>
    setOpened(current => current && { ...current, action });

  const turn = ({ name, isOn }: AzitSite) => {
    try {
      turnSite(name, !isOn);
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  };
  const test = ({ name, label }: AzitSite) => {
    close();
    testSite(name).then(
      user =>
        showToast(
          user
            ? getString('azit.sites.worksAs', { name: label, user })
            : getString('azit.sites.works', { name: label }),
        ),
      error =>
        showToast(
          getString('trackingScreen.updateFailed', {
            name: label,
            error: getErrorMessage(error),
          }),
        ),
    );
  };

  return (
    <SafeAreaView excludeTop>
      <Provider>
        <Appbar
          title={getString('azit.sites.title')}
          mode="small"
          handleGoBack={() => navigation.goBack()}
          theme={theme}
        />
        <ScrollView contentContainerStyle={styles.content}>
          {sites.map(item => (
            <View key={item.name} style={styles.row}>
              <View style={styles.text}>
                <List.Item
                  title={item.label}
                  description={describe(item, sites.length === 1) || undefined}
                  onPress={() => setOpened({ name: item.name, action: 'menu' })}
                  theme={theme}
                />
              </View>
              <Switch
                accessibilityLabel={getString('azit.sites.use', {
                  name: item.label,
                })}
                value={item.isOn}
                onValueChange={() => turn(item)}
              />
            </View>
          ))}
          <List.Item
            icon="plus"
            title={getString('azit.sites.add')}
            onPress={() => setAdding(true)}
            theme={theme}
          />
          {sites.length > 1 ? (
            <List.InfoItem title={getString('azit.sites.info')} theme={theme} />
          ) : null}
        </ScrollView>

        {adding ? (
          <TrackerLoginDialog
            visible
            trackerName="Azilist"
            usernameLabel={getString('azit.serverLabel')}
            passwordLabel={getString('azit.tokenLabel')}
            onDismiss={() => setAdding(false)}
            onSubmit={async (server, token) => {
              const name = await addSite(server, token);
              setAdding(false);
              showToast(
                getString('trackingScreen.loggedIn', { name: 'Azilist' }),
              );
              backgroundTasks.enqueue({
                name: 'LINK_AZIT',
                data: { fromAniList: false, unlinkAniList: false, site: name },
              });
            }}
          />
        ) : null}

        {site && opened?.action === 'menu' ? (
          <Dialog.Root visible onDismiss={close}>
            <Dialog.Title>{site.label}</Dialog.Title>
            <Dialog.List>
              <List.Item
                icon="connection"
                title={getString('azit.sites.test')}
                onPress={() => test(site)}
                theme={theme}
              />
              <List.Item
                icon="pencil-outline"
                title={getString('azit.sites.rename')}
                onPress={() => {
                  setNameText(site.auth.meta?.label ?? '');
                  show('rename');
                }}
                theme={theme}
              />
              <List.Item
                icon="link-variant"
                title={getString('azit.sites.change')}
                onPress={() => show('change')}
                theme={theme}
              />
              {index > 0 ? (
                <List.Item
                  icon="arrow-up"
                  title={getString('azit.sites.up')}
                  onPress={() => {
                    moveSite(site.name, -1);
                    close();
                  }}
                  theme={theme}
                />
              ) : null}
              {index < sites.length - 1 ? (
                <List.Item
                  icon="arrow-down"
                  title={getString('azit.sites.down')}
                  onPress={() => {
                    moveSite(site.name, 1);
                    close();
                  }}
                  theme={theme}
                />
              ) : null}
              <List.Item
                icon="link-variant-off"
                title={getString('azit.sites.disconnect')}
                onPress={() => show('disconnect')}
                theme={theme}
              />
            </Dialog.List>
            <Dialog.Actions>
              <Dialog.Action onPress={close}>
                {getString('common.cancel')}
              </Dialog.Action>
            </Dialog.Actions>
          </Dialog.Root>
        ) : null}

        {site && opened?.action === 'rename' ? (
          <Dialog.Root visible onDismiss={close}>
            <Dialog.Title>{getString('azit.sites.rename')}</Dialog.Title>
            <Dialog.Content>
              <TextInput
                mode="outlined"
                label={getString('azit.sites.name')}
                value={nameText}
                onChangeText={setNameText}
                maxLength={40}
                textColor={theme.onSurface}
                theme={{ colors: { primary: theme.primary } }}
                style={styles.input}
              />
              <Text style={{ color: theme.onSurfaceVariant }}>
                {getString('azit.sites.nameHint')}
              </Text>
            </Dialog.Content>
            <Dialog.Actions>
              <Dialog.Action onPress={close}>
                {getString('common.cancel')}
              </Dialog.Action>
              <Dialog.Action
                onPress={() => {
                  renameSite(site.name, nameText);
                  close();
                }}
              >
                {getString('common.save')}
              </Dialog.Action>
            </Dialog.Actions>
          </Dialog.Root>
        ) : null}

        {site && opened?.action === 'change' ? (
          <TrackerLoginDialog
            visible
            trackerName={site.label}
            initialUsername={site.auth.meta?.server}
            passwordOptional
            usernameLabel={getString('azit.serverLabel')}
            passwordLabel={getString('azit.sites.keepToken')}
            onDismiss={close}
            onSubmit={async (server, token) => {
              await changeSite(site.name, server, token);
              forgetReadingList(site.name);
              close();
            }}
          />
        ) : null}

        {site ? (
          <ConfirmationDialog
            title={getString('azit.sites.disconnect')}
            message={getString('azit.sites.disconnectMessage', {
              name: site.label,
            })}
            visible={opened?.action === 'disconnect'}
            confirmLabel={getString('azit.sites.disconnect')}
            confirmTone="danger"
            onConfirm={() => {
              disconnectSite(site.name);
              forgetReadingList(site.name);
            }}
            onDismiss={close}
          />
        ) : null}
      </Provider>
    </SafeAreaView>
  );
};

export default AzitSitesScreen;

const styles = StyleSheet.create({
  content: { paddingVertical: 8 },
  input: { backgroundColor: 'transparent', marginBottom: 8 },
  row: { alignItems: 'center', flexDirection: 'row', paddingEnd: 16 },
  text: { flex: 1 },
});
