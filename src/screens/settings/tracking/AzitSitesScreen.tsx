import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useMMKVListener } from 'react-native-mmkv';
import { Provider } from 'react-native-paper';

import { Appbar, List, SafeAreaView } from '@components';
import Switch from '@components/Switch/Switch';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import type { AzitSitesScreenProps } from '@navigators/types';
import type { AzitName } from '@services/Trackers';
import {
  type AzitSite,
  comparableAddress,
  completeSites,
  getAzitSites,
  turnSite,
} from '@services/Trackers/azitSites';
import { getErrorMessage } from '@utils/error';
import { MMKVStorage } from '@utils/mmkv/mmkv';
import { showToast } from '@utils/showToast';
import AzitLoginDialog from './AzitLoginDialog';
import AzitSiteDialogs, { type SiteAction } from './AzitSiteDialogs';

/** Under the site's name: its place, its account, its address when it was renamed. */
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
  const [opened, setOpened] = useState<{
    name: AzitName;
    action: SiteAction;
  }>();

  useEffect(() => {
    void completeSites();
  }, []);

  const site = sites.find(({ name }) => name === opened?.name);

  const turn = ({ name, isOn }: AzitSite) => {
    try {
      turnSite(name, !isOn);
    } catch (error) {
      showToast(getErrorMessage(error));
    }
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
          <AzitLoginDialog visible onClose={() => setAdding(false)} />
        ) : null}
        {site && opened ? (
          <AzitSiteDialogs
            site={site}
            action={opened.action}
            isFirst={sites[0] === site}
            isLast={sites.at(-1) === site}
            onOpen={action => setOpened({ name: site.name, action })}
            onClose={() => setOpened(undefined)}
          />
        ) : null}
      </Provider>
    </SafeAreaView>
  );
};

export default AzitSitesScreen;

const styles = StyleSheet.create({
  content: { paddingVertical: 8 },
  row: { alignItems: 'center', flexDirection: 'row', paddingEnd: 16 },
  text: { flex: 1 },
});
