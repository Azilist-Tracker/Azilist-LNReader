import { StyleSheet, Text, View } from 'react-native';

import { Button, NovelCoverImage } from '@components';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { fromAzit } from '@services/Trackers/azit';
import type { AzitCandidate } from '@services/Trackers/azitCreate';
import { getStatusLabel } from '../constants';
import { getNovelTypeLabel } from './novelTypes';

interface CandidatesCardProps {
  title: string;
  description: string;
  candidates: AzitCandidate[];
  /** The name of the Azilist site they are on. */
  siteLabel: string;
  disabled: boolean;
  onPick: (candidate: AzitCandidate) => void;
}

/** Titles the site already has, to link the novel to instead of making one. */
const CandidatesCard = ({
  title,
  description,
  candidates,
  siteLabel,
  disabled,
  onPick,
}: CandidatesCardProps) => {
  const theme = useTheme();
  const secondaryText = { color: theme.onSurfaceVariant };
  const getDetails = ({ type, status }: AzitCandidate) =>
    [
      getNovelTypeLabel(type),
      status && fromAzit[status]
        ? getString('trackingScreen.search.inLibrary', {
            name: siteLabel,
            status: getStatusLabel(fromAzit[status]),
          })
        : getString('trackingScreen.search.notInLibrary'),
    ].join(' • ');

  return (
    <View
      style={[styles.card, { backgroundColor: theme.surfaceContainerHigh }]}
    >
      <Text style={[styles.title, { color: theme.onSurface }]}>{title}</Text>
      <Text style={secondaryText}>{description}</Text>
      {candidates.map(candidate => (
        <View key={candidate.id} style={styles.candidate}>
          <NovelCoverImage
            uri={candidate.coverImage}
            theme={theme}
            iconSize={20}
            style={styles.cover}
          />
          <View style={styles.flex}>
            <Text
              numberOfLines={2}
              style={[styles.candidateTitle, { color: theme.onSurface }]}
            >
              {candidate.title}
            </Text>
            <Text style={secondaryText}>{getDetails(candidate)}</Text>
            {candidate.theirName && candidate.theirName !== candidate.title ? (
              <Text numberOfLines={2} style={secondaryText}>
                {getString('azit.create.similarName', {
                  name: candidate.theirName,
                })}
              </Text>
            ) : null}
          </View>
          <Button
            mode="outlined"
            disabled={disabled}
            onPress={() => onPick(candidate)}
            title={getString('azit.create.linkThis')}
          />
        </View>
      ))}
    </View>
  );
};

export default CandidatesCard;

const styles = StyleSheet.create({
  candidate: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  candidateTitle: { fontSize: 15, fontWeight: '600' },
  card: { borderRadius: 16, gap: 10, padding: 16 },
  cover: { borderRadius: 4, height: 72, width: 48 },
  flex: { flex: 1 },
  title: { fontSize: 16, fontWeight: '600' },
});
