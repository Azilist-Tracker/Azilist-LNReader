import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { TextInput } from 'react-native-paper';

import { ConfirmationDialog, Dialog, List } from '@components';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import {
  type AzitSite,
  changeSite,
  disconnectSite,
  moveSite,
  renameSite,
  testSite,
} from '@services/Trackers/azitSites';
import { forgetReadingList } from '@services/Trackers/readingList';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import TrackerLoginDialog from '../components/TrackerLoginDialog';

export type SiteAction = 'menu' | 'rename' | 'change' | 'disconnect';

interface SiteDialogProps {
  site: AzitSite;
  onClose: () => void;
}

interface SiteMenuProps extends SiteDialogProps {
  isFirst: boolean;
  isLast: boolean;
  onOpen: (action: SiteAction) => void;
}

const showTestResult = ({ name, label }: AzitSite) =>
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

const SiteMenuDialog = ({
  site,
  isFirst,
  isLast,
  onOpen,
  onClose,
}: SiteMenuProps) => {
  const theme = useTheme();
  const move = (step: 1 | -1) => {
    moveSite(site.name, step);
    onClose();
  };

  return (
    <Dialog.Root visible onDismiss={onClose}>
      <Dialog.Title>{site.label}</Dialog.Title>
      <Dialog.List>
        <List.Item
          icon="connection"
          title={getString('azit.sites.test')}
          onPress={() => {
            onClose();
            void showTestResult(site);
          }}
          theme={theme}
        />
        <List.Item
          icon="pencil-outline"
          title={getString('azit.sites.rename')}
          onPress={() => onOpen('rename')}
          theme={theme}
        />
        <List.Item
          icon="link-variant"
          title={getString('azit.sites.change')}
          onPress={() => onOpen('change')}
          theme={theme}
        />
        {isFirst ? null : (
          <List.Item
            icon="arrow-up"
            title={getString('azit.sites.up')}
            onPress={() => move(-1)}
            theme={theme}
          />
        )}
        {isLast ? null : (
          <List.Item
            icon="arrow-down"
            title={getString('azit.sites.down')}
            onPress={() => move(1)}
            theme={theme}
          />
        )}
        <List.Item
          icon="link-variant-off"
          title={getString('azit.sites.disconnect')}
          onPress={() => onOpen('disconnect')}
          theme={theme}
        />
      </Dialog.List>
      <Dialog.Actions>
        <Dialog.Action onPress={onClose}>
          {getString('common.cancel')}
        </Dialog.Action>
      </Dialog.Actions>
    </Dialog.Root>
  );
};

const RenameSiteDialog = ({ site, onClose }: SiteDialogProps) => {
  const theme = useTheme();
  const [name, setName] = useState(site.auth.meta?.label ?? '');

  return (
    <Dialog.Root visible onDismiss={onClose}>
      <Dialog.Title>{getString('azit.sites.rename')}</Dialog.Title>
      <Dialog.Content>
        <TextInput
          mode="outlined"
          label={getString('azit.sites.name')}
          value={name}
          onChangeText={setName}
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
        <Dialog.Action onPress={onClose}>
          {getString('common.cancel')}
        </Dialog.Action>
        <Dialog.Action
          onPress={() => {
            renameSite(site.name, name);
            onClose();
          }}
        >
          {getString('common.save')}
        </Dialog.Action>
      </Dialog.Actions>
    </Dialog.Root>
  );
};

/** What can be done with a linked site: its menu, then the dialog of each choice. */
const AzitSiteDialogs = ({
  site,
  action,
  isFirst,
  isLast,
  onOpen,
  onClose,
}: SiteMenuProps & { action: SiteAction }) => (
  <>
    {action === 'menu' ? (
      <SiteMenuDialog
        site={site}
        isFirst={isFirst}
        isLast={isLast}
        onOpen={onOpen}
        onClose={onClose}
      />
    ) : null}
    {action === 'rename' ? (
      <RenameSiteDialog site={site} onClose={onClose} />
    ) : null}
    {action === 'change' ? (
      <TrackerLoginDialog
        visible
        trackerName={site.label}
        initialUsername={site.auth.meta?.server}
        passwordOptional
        usernameLabel={getString('azit.serverLabel')}
        passwordLabel={getString('azit.sites.keepToken')}
        onDismiss={onClose}
        onSubmit={async (server, token) => {
          await changeSite(site.name, server, token);
          forgetReadingList(site.name);
          onClose();
        }}
      />
    ) : null}
    <ConfirmationDialog
      title={getString('azit.sites.disconnect')}
      message={getString('azit.sites.disconnectMessage', { name: site.label })}
      visible={action === 'disconnect'}
      confirmLabel={getString('azit.sites.disconnect')}
      confirmTone="danger"
      onConfirm={() => {
        disconnectSite(site.name);
        forgetReadingList(site.name);
      }}
      onDismiss={onClose}
    />
  </>
);

export default AzitSiteDialogs;

const styles = StyleSheet.create({
  input: { backgroundColor: 'transparent', marginBottom: 8 },
});
