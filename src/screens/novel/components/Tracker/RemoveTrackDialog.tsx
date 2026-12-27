import { useState } from 'react';

import { Checkbox, Dialog } from '@components';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import type { TrackerName } from '@services/Trackers';

interface RemoveTrackDialogProps {
  trackerName: TrackerName;
  title: string;
  /** The tracker can remove the entry from its own list too. */
  canRemoveRemote: boolean;
  onDismiss: () => void;
  onRemove: (fromTracker: boolean) => void;
}

const RemoveTrackDialog = ({
  trackerName,
  title,
  canRemoveRemote,
  onDismiss,
  onRemove,
}: RemoveTrackDialogProps) => {
  const theme = useTheme();
  const [fromTracker, setFromTracker] = useState(false);

  return (
    <Dialog.Root visible onDismiss={onDismiss}>
      <Dialog.Title>{getString('trackingScreen.remove.title')}</Dialog.Title>
      <Dialog.Description>
        {getString('trackingScreen.remove.message', {
          title,
          name: trackerName,
        })}
      </Dialog.Description>
      {canRemoveRemote ? (
        <Dialog.List>
          <Checkbox
            label={getString('trackingScreen.remove.alsoRemote', {
              name: trackerName,
            })}
            status={fromTracker}
            onPress={() => setFromTracker(!fromTracker)}
            theme={theme}
          />
        </Dialog.List>
      ) : null}
      <Dialog.Actions>
        <Dialog.Action onPress={onDismiss}>
          {getString('common.cancel')}
        </Dialog.Action>
        <Dialog.Action
          tone="danger"
          onPress={() => {
            onRemove(fromTracker);
            onDismiss();
          }}
        >
          {getString('common.remove')}
        </Dialog.Action>
      </Dialog.Actions>
    </Dialog.Root>
  );
};

export default RemoveTrackDialog;
