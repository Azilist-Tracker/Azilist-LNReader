import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { TextInput } from 'react-native-paper';

import { Dialog, List, RadioButton, SwitchItem } from '@components';
import { useAppSettings } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import type { ThemeColors } from '@theme/types';

const SLOTS = [-1, 0, 1, 2, 3, 4];
const AHEAD = [0, 1, 2, 3, 5, 10, 20, 50];
const MAX_AHEAD = 999;

const slotLabel = (slots: number) =>
  slots < 0
    ? getString('downloadSettings.never')
    : slots === 0
      ? getString('downloadSettings.lastRead')
      : getString('downloadSettings.before', { count: slots });
const aheadLabel = (count: number) =>
  count > 0
    ? getString('downloadSettings.chapters', { count })
    : getString('downloadSettings.off');

/** Which downloads go once read, and how many are kept ahead. */
const DownloadSettings = ({ theme }: { theme: ThemeColors }) => {
  const {
    deleteAfterReadSlots = -1,
    deleteAfterMarkedRead = false,
    deleteAfterAutoMarkedRead = false,
    deleteBookmarked = false,
    downloadAhead = 0,
    setAppSettings,
  } = useAppSettings();
  const [dialog, setDialog] = useState<'slots' | 'ahead'>();
  const [custom, setCustom] = useState('');
  const close = () => setDialog(undefined);

  const customAhead = Math.min(MAX_AHEAD, Math.floor(Number(custom)));
  const choices = dialog === 'slots' ? SLOTS : AHEAD;
  const value = dialog === 'slots' ? deleteAfterReadSlots : downloadAhead;
  const pick = (choice: number) => {
    setAppSettings(
      dialog === 'slots'
        ? { deleteAfterReadSlots: choice }
        : { downloadAhead: choice },
    );
    close();
  };

  return (
    <>
      <List.SubHeader divided theme={theme}>
        {getString('downloadSettings.aheadGroup')}
      </List.SubHeader>
      <List.Item
        title={getString('downloadSettings.downloadAhead')}
        description={`${aheadLabel(downloadAhead)}. ${getString(
          'downloadSettings.downloadAheadDescription',
        )}`}
        onPress={() => {
          setCustom(AHEAD.includes(downloadAhead) ? '' : String(downloadAhead));
          setDialog('ahead');
        }}
        theme={theme}
      />
      <List.SubHeader divided theme={theme}>
        {getString('downloadSettings.deleteGroup')}
      </List.SubHeader>
      <List.Item
        title={getString('downloadSettings.afterReading')}
        description={slotLabel(deleteAfterReadSlots)}
        onPress={() => setDialog('slots')}
        theme={theme}
      />
      <SwitchItem
        label={getString('downloadSettings.afterMarkedRead')}
        description={getString('downloadSettings.afterMarkedReadDescription')}
        value={deleteAfterMarkedRead}
        onPress={() =>
          setAppSettings({ deleteAfterMarkedRead: !deleteAfterMarkedRead })
        }
        theme={theme}
      />
      {deleteAfterMarkedRead ? (
        <SwitchItem
          label={getString('downloadSettings.afterAutoMarkedRead')}
          description={getString(
            'downloadSettings.afterAutoMarkedReadDescription',
          )}
          value={deleteAfterAutoMarkedRead}
          onPress={() =>
            setAppSettings({
              deleteAfterAutoMarkedRead: !deleteAfterAutoMarkedRead,
            })
          }
          theme={theme}
        />
      ) : null}
      {deleteAfterMarkedRead || deleteAfterReadSlots >= 0 ? (
        <SwitchItem
          label={getString('downloadSettings.deleteBookmarked')}
          value={deleteBookmarked}
          onPress={() =>
            setAppSettings({ deleteBookmarked: !deleteBookmarked })
          }
          theme={theme}
        />
      ) : null}

      <Dialog.Root visible={dialog !== undefined} onDismiss={close}>
        <Dialog.Title>
          {getString(
            dialog === 'slots'
              ? 'downloadSettings.afterReading'
              : 'downloadSettings.downloadAhead',
          )}
        </Dialog.Title>
        <Dialog.List>
          <ScrollView style={styles.choices}>
            {choices.map(choice => (
              <RadioButton
                key={choice}
                label={
                  dialog === 'slots' ? slotLabel(choice) : aheadLabel(choice)
                }
                status={choice === value}
                onPress={() => pick(choice)}
                theme={theme}
              />
            ))}
          </ScrollView>
        </Dialog.List>
        {dialog === 'ahead' ? (
          <TextInput
            mode="outlined"
            dense
            label={getString('downloadSettings.custom')}
            value={custom}
            onChangeText={setCustom}
            keyboardType="number-pad"
            textColor={theme.onSurface}
            theme={{ colors: { primary: theme.primary } }}
            style={styles.input}
          />
        ) : null}
        <Dialog.Actions>
          <Dialog.Action onPress={close}>
            {getString('common.cancel')}
          </Dialog.Action>
          {dialog === 'ahead' ? (
            <Dialog.Action
              disabled={!(customAhead > 0)}
              onPress={() => pick(customAhead)}
            >
              {getString('common.save')}
            </Dialog.Action>
          ) : null}
        </Dialog.Actions>
      </Dialog.Root>
    </>
  );
};

export default DownloadSettings;

const styles = StyleSheet.create({
  choices: { maxHeight: 360 },
  input: { backgroundColor: 'transparent' },
});
