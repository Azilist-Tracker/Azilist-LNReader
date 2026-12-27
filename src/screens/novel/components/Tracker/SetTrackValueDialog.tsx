import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { TextInput } from 'react-native-paper';

import { Dialog } from '@components';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { isDateText, toDateText } from './values';

interface SetTrackValueDialogProps {
  title: string;
  kind: 'number' | 'date';
  value: string;
  onDismiss: () => void;
  /** An empty text clears the value. */
  onSave: (value: string) => void;
}

/** The volumes read, and the dates of an entry. */
const SetTrackValueDialog = ({
  title,
  kind,
  value,
  onDismiss,
  onSave,
}: SetTrackValueDialogProps) => {
  const theme = useTheme();
  const [text, setText] = useState(value);
  const typed = text.trim();
  const isValid =
    !typed || (kind === 'date' ? isDateText(typed) : Number(typed) >= 0);

  return (
    <Dialog.Root visible onDismiss={onDismiss}>
      <Dialog.Title>{title}</Dialog.Title>
      <Dialog.Content>
        <TextInput
          value={text}
          onChangeText={setText}
          mode="outlined"
          keyboardType={
            kind === 'date' ? 'numbers-and-punctuation' : 'decimal-pad'
          }
          placeholder={kind === 'date' ? 'YYYY-MM-DD' : '0'}
          textColor={theme.onSurface}
          theme={{ colors: { primary: theme.primary } }}
          style={styles.input}
        />
        {isValid ? null : (
          <Text style={{ color: theme.error }}>
            {getString(
              kind === 'date'
                ? 'trackingScreen.edit.invalidDate'
                : 'trackingScreen.edit.invalidNumber',
            )}
          </Text>
        )}
      </Dialog.Content>
      <Dialog.Actions>
        {kind === 'date' ? (
          <Dialog.Action onPress={() => setText(toDateText(new Date()))}>
            {getString('trackingScreen.edit.today')}
          </Dialog.Action>
        ) : null}
        <Dialog.Action onPress={onDismiss}>
          {getString('common.cancel')}
        </Dialog.Action>
        <Dialog.Action
          disabled={!isValid}
          onPress={() => {
            onSave(typed);
            onDismiss();
          }}
        >
          {getString('common.save')}
        </Dialog.Action>
      </Dialog.Actions>
    </Dialog.Root>
  );
};

export default SetTrackValueDialog;

const styles = StyleSheet.create({
  input: { backgroundColor: 'transparent' },
});
