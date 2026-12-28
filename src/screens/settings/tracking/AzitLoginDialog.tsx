import { getString } from '@i18n/translations';
import { backgroundTasks } from '@services/backgroundTasks';
import { addSite } from '@services/Trackers/azitSites';
import { showToast } from '@utils/showToast';
import TrackerLoginDialog from '../components/TrackerLoginDialog';

interface AzitLoginDialogProps {
  visible: boolean;
  /** Dismissed, or the site is linked. */
  onClose: () => void;
}

/** Links an Azilist site, with its address and a device token made on it. */
const AzitLoginDialog = ({ visible, onClose }: AzitLoginDialogProps) => {
  const login = async (server: string, token: string) => {
    const site = await addSite(server, token);
    onClose();
    showToast(getString('trackingScreen.loggedIn', { name: 'Azilist' }));
    // The novels Azilist already has link themselves, in the background.
    backgroundTasks.enqueue({
      name: 'LINK_AZIT',
      data: { fromAniList: false, unlinkAniList: false, site },
    });
  };

  return (
    <TrackerLoginDialog
      visible={visible}
      trackerName="Azilist"
      usernameLabel={getString('azit.serverLabel')}
      passwordLabel={getString('azit.tokenLabel')}
      onDismiss={onClose}
      onSubmit={login}
    />
  );
};

export default AzitLoginDialog;
