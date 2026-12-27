import { Fragment, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useMMKVObject } from 'react-native-mmkv';

import { Checkbox, Dialog, List, SwitchItem } from '@components';
import { getString } from '@i18n/translations';
import { backgroundTasks } from '@services/backgroundTasks';
import {
  LINK_REPORT_KEY,
  type LinkReport,
} from '@services/Trackers/linkLibrary';
import type { ThemeColors } from '@theme/types';
import { showToast } from '@utils/showToast';
import { trackSettings } from '@services/Trackers/trackLinks';

const summarize = ({
  linked,
  missing,
  failed,
}: Pick<LinkReport, 'linked' | 'missing' | 'failed'>) =>
  getString('azit.link.summary', {
    linked,
    missing: missing.length,
    failed: failed.length,
  });

/** The settings only Azilist has: linking the library, all at once or on its own. */
const AzitSettings = ({
  theme,
  hasAniList,
}: {
  theme: ThemeColors;
  hasAniList: boolean;
}) => {
  const [autoLink, setAutoLink] = useState(trackSettings.autoLinkAzit.get);
  const [migrating, setMigrating] = useState(false);
  const [unlinkAniList, setUnlinkAniList] = useState(false);
  const [showsReport, setShowsReport] = useState(false);
  const [report] = useMMKVObject<LinkReport>(LINK_REPORT_KEY);

  const link = (fromAniList: boolean) => {
    backgroundTasks.enqueue({
      name: 'LINK_AZIT',
      data: { fromAniList, unlinkAniList: fromAniList && unlinkAniList },
    });
    showToast(getString('azit.link.started'));
  };
  const names = (title: string, novels: LinkReport['missing']) =>
    novels.length ? (
      <>
        <Text style={[styles.heading, { color: theme.primary }]}>{title}</Text>
        {novels.map(({ id, name }) => (
          <Text key={id} style={{ color: theme.onSurface }}>
            {name}
          </Text>
        ))}
      </>
    ) : null;
  const summary = report && summarize(report);

  return (
    <>
      <List.SubHeader divided theme={theme}>
        {getString('azit.link.group')}
      </List.SubHeader>
      <SwitchItem
        label={getString('azit.autoLink')}
        description={getString('azit.autoLinkDescription')}
        value={autoLink}
        theme={theme}
        onPress={() => {
          trackSettings.autoLinkAzit.set(!autoLink);
          setAutoLink(!autoLink);
        }}
      />
      <List.Item
        icon="link-variant"
        title={getString('azit.link.library')}
        description={getString('azit.link.libraryDescription')}
        onPress={() => link(false)}
        theme={theme}
      />
      {hasAniList ? (
        <List.Item
          icon="swap-horizontal"
          title={getString('azit.link.migrate')}
          description={getString('azit.link.migrateDescription')}
          onPress={() => setMigrating(true)}
          theme={theme}
        />
      ) : null}
      {summary ? (
        <List.Item
          icon="history"
          title={getString('azit.link.report')}
          description={summary}
          onPress={() => setShowsReport(true)}
          theme={theme}
        />
      ) : null}

      <Dialog.Root visible={migrating} onDismiss={() => setMigrating(false)}>
        <Dialog.Title>{getString('azit.link.migrate')}</Dialog.Title>
        <Dialog.Description>
          {getString('azit.link.migrateExplanation')}
        </Dialog.Description>
        <Dialog.List>
          <Checkbox
            label={getString('azit.link.unlinkAniList')}
            status={unlinkAniList}
            onPress={() => setUnlinkAniList(!unlinkAniList)}
            theme={theme}
          />
        </Dialog.List>
        <Dialog.Actions>
          <Dialog.Action onPress={() => setMigrating(false)}>
            {getString('common.cancel')}
          </Dialog.Action>
          <Dialog.Action
            onPress={() => {
              setMigrating(false);
              link(true);
            }}
          >
            {getString('azit.link.start')}
          </Dialog.Action>
        </Dialog.Actions>
      </Dialog.Root>
      {report && showsReport ? (
        <Dialog.Root visible onDismiss={() => setShowsReport(false)}>
          <Dialog.Title>{getString('azit.link.report')}</Dialog.Title>
          <Dialog.Description>{summary}</Dialog.Description>
          <Dialog.ScrollArea>
            <ScrollView contentContainerStyle={styles.report}>
              {(report.sites ?? [{ ...report, name: '' }]).map(site => (
                <Fragment key={site.name}>
                  {site.name ? (
                    <Text style={[styles.site, { color: theme.onSurface }]}>
                      {site.name}: {summarize(site)}
                    </Text>
                  ) : null}
                  {names(getString('azit.link.missing'), site.missing)}
                  {names(getString('azit.link.failed'), site.failed)}
                </Fragment>
              ))}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Dialog.Action onPress={() => setShowsReport(false)}>
              {getString('common.ok')}
            </Dialog.Action>
          </Dialog.Actions>
        </Dialog.Root>
      ) : null}
    </>
  );
};

export default AzitSettings;

const styles = StyleSheet.create({
  heading: { fontWeight: '600', marginTop: 8 },
  site: { fontWeight: '600', marginTop: 12 },
  report: { gap: 6, paddingHorizontal: 24, paddingVertical: 12 },
});
