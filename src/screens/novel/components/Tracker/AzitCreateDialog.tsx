import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Appbar, Button } from '@components';
import type { NovelInfo } from '@database/types';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import type { AzitName } from '@services/Trackers';
import type { AzitAuth } from '@services/Trackers/azit';
import { getTrackerLabel } from '@services/Trackers/azitSites';
import CandidatesCard from './azitCreate/CandidatesCard';
import CreateFormFields from './azitCreate/CreateFormFields';
import { areDatesValid } from './azitCreate/formTexts';
import { useAzitCreation } from './azitCreate/useAzitCreation';

interface AzitCreateDialogProps {
  auth: AzitAuth;
  /** The Azilist site it is created in. */
  siteName?: AzitName;
  novel: NovelInfo;
  /** The name searched, when it is not the novel's. */
  title?: string;
  onDismiss: () => void;
  /** The novel is linked: to the new title, or to the one picked. */
  onLinked: () => void;
}

interface LoadingStateProps {
  error?: string;
  onRetry: () => void;
}

/** Shown while the page is read, or when it could not be. */
const LoadingState = ({ error, onRetry }: LoadingStateProps) => {
  const theme = useTheme();
  return (
    <View style={styles.center}>
      {error ? (
        <>
          <Text style={[styles.message, { color: theme.onSurface }]}>
            {getString('azit.create.failed', { error })}
          </Text>
          <Button
            mode="outlined"
            title={getString('azit.create.retry')}
            onPress={onRetry}
          />
        </>
      ) : (
        <>
          <ActivityIndicator size="large" color={theme.primary} />
          <Text style={[styles.message, { color: theme.onSurfaceVariant }]}>
            {getString('azit.create.reading')}
          </Text>
        </>
      )}
    </View>
  );
};

/**
 * "Create in Azilist": the title as Azilist would make it from the novel's page and
 * from what the app knows, to check and change before anything is made. A
 * title Azilist already has is offered first.
 */
const AzitCreateDialog = ({
  auth,
  siteName = 'Azit',
  novel,
  title,
  onDismiss,
  onLinked,
}: AzitCreateDialogProps) => {
  const theme = useTheme();
  const siteLabel = getTrackerLabel(siteName);
  const {
    draft,
    form,
    texts,
    error,
    saving,
    retry,
    changeForm,
    changeTexts,
    checkTitle,
    save,
  } = useAzitCreation({ auth, siteName, novel, title, onLinked });

  const similar = draft?.similar.filter(
    candidate => candidate.id !== draft.existing?.id,
  );
  const canCreate =
    !!form?.title.trim() &&
    !!form.type &&
    (!texts || areDatesValid(texts)) &&
    !saving;

  return (
    <Modal
      visible
      animationType="slide"
      navigationBarTranslucent
      statusBarTranslucent
      onRequestClose={onDismiss}
    >
      <SafeAreaView
        edges={['left', 'right', 'bottom']}
        style={[styles.flex, { backgroundColor: theme.background }]}
      >
        <Appbar
          mode="small"
          title={
            siteLabel === 'Azilist'
              ? getString('azit.create.title')
              : getString('azit.create.titleOn', { name: siteLabel })
          }
          handleGoBack={onDismiss}
          theme={theme}
        />
        {!draft || !form || !texts ? (
          <LoadingState error={error} onRetry={retry} />
        ) : (
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.flex}
          >
            <ScrollView
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
            >
              {draft.existing ? (
                <CandidatesCard
                  title={getString('azit.create.existing')}
                  description={getString('azit.create.existingText')}
                  candidates={[draft.existing]}
                  siteLabel={siteLabel}
                  disabled={saving}
                  onPick={candidate => void save(candidate)}
                />
              ) : null}
              {similar?.length ? (
                <CandidatesCard
                  title={getString('azit.create.similar')}
                  description={getString('azit.create.similarText')}
                  candidates={similar}
                  siteLabel={siteLabel}
                  disabled={saving}
                  onPick={candidate => void save(candidate)}
                />
              ) : null}
              <CreateFormFields
                draft={draft}
                pluginId={novel.pluginId}
                form={form}
                texts={texts}
                onChange={changeForm}
                onChangeTexts={changeTexts}
                onTitleBlur={checkTitle}
              />
            </ScrollView>
            <View
              style={[styles.footer, { borderTopColor: theme.outlineVariant }]}
            >
              <Button
                title={getString('common.cancel')}
                disabled={saving}
                onPress={onDismiss}
              />
              <Button
                mode="contained"
                title={getString('azit.create.action')}
                loading={saving}
                disabled={!canCreate}
                onPress={() => void save()}
              />
            </View>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </Modal>
  );
};

export default AzitCreateDialog;

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    flex: 1,
    gap: 16,
    justifyContent: 'center',
    padding: 32,
  },
  content: { gap: 12, padding: 16, paddingBottom: 32 },
  flex: { flex: 1 },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
    padding: 12,
  },
  message: { fontSize: 15, textAlign: 'center' },
});
