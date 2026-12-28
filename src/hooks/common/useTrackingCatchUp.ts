import { useEffect } from 'react';
import { AppState } from 'react-native';

import { deletePendingChapters } from '@services/readChapters';
import { completeSites } from '@services/Trackers/azitSites';
import { flushAllWaiting } from '@services/Trackers/trackSync';

const RETRY_WAITING_MS = 60_000;

/**
 * Chapters read while a tracker was away go out when the app starts or comes
 * back; so do the deletions a closed reader left behind.
 */
export const useTrackingCatchUp = (enabled: boolean | undefined) => {
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const sendWaiting = () => {
      void flushAllWaiting();
    };
    // Nothing tells when the network is back, so it is tried every minute.
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        sendWaiting();
      }
    }, RETRY_WAITING_MS);
    sendWaiting();
    void completeSites();
    void deletePendingChapters();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        sendWaiting();
      }
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [enabled]);
};
