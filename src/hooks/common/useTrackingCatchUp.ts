import { useEffect } from 'react';
import { AppState } from 'react-native';

import { navigationRef } from '@navigators/ShareIntentHandler';
import { deletePendingChapters } from '@services/readChapters';
import { completeSites } from '@services/Trackers/azitSites';
import {
  onReaderLeft,
  retrySites,
  sendToSites,
  syncSites,
} from '@services/Trackers/azitSync';
import { flushOthersWaiting } from '@services/Trackers/trackSync';

const RETRY_WAITING_MS = 60_000;

/**
 * Keeps the trackers up to date while the app is open. The Azilist sites get
 * their list when the reader or the app is left, and are read when it opens.
 * Chapters read while a tracker was away go out when the app starts or comes
 * back; so do the deletions a closed reader left behind.
 */
export const useTrackingCatchUp = (enabled: boolean | undefined) => {
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const catchUp = () => {
      void flushOthersWaiting();
      void syncSites();
    };
    // Nothing tells when the network or a server is back: those that gave no
    // answer, and only those, are tried every minute.
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void flushOthersWaiting();
        void retrySites();
      }
    }, RETRY_WAITING_MS);
    catchUp();
    void completeSites();
    void deletePendingChapters();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        catchUp();
      } else if (state === 'background') {
        // Timers stop there.
        void sendToSites();
      }
    });
    let wasReading = false;
    const stopListening = navigationRef.addListener('state', () => {
      const isReading = navigationRef.getCurrentRoute()?.name === 'Chapter';
      if (wasReading && !isReading) {
        onReaderLeft();
      }
      wasReading = isReading;
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
      stopListening();
    };
  }, [enabled]);
};
