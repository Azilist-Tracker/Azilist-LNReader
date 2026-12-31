import { renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { useTrackingCatchUp } from '../useTrackingCatchUp';

const mockSync = {
  onReaderLeft: jest.fn(),
  retrySites: jest.fn(),
  sendToSites: jest.fn(),
  syncSites: jest.fn(),
};
let mockRoute = 'Novel';
let mockNavigate: () => void;

jest.mock('@navigators/ShareIntentHandler', () => ({
  navigationRef: {
    getCurrentRoute: () => ({ name: mockRoute }),
    addListener: (_event: string, listener: () => void) => {
      mockNavigate = listener;
      return () => {};
    },
  },
}));
jest.mock('@services/readChapters', () => ({ deletePendingChapters() {} }));
jest.mock('@services/Trackers/azitSites', () => ({ completeSites() {} }));
jest.mock('@services/Trackers/azitSync', () => ({
  onReaderLeft: () => mockSync.onReaderLeft(),
  retrySites: () => mockSync.retrySites(),
  sendToSites: () => mockSync.sendToSites(),
  syncSites: () => mockSync.syncSites(),
}));
jest.mock('@services/Trackers/trackSync', () => ({ flushOthersWaiting() {} }));

const goTo = (route: string) => {
  mockRoute = route;
  mockNavigate();
};

it('syncs when the app opens, and sends when the reader or the app is left', () => {
  let setState: (state: string) => void = () => {};
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_event, listener) => {
      setState = listener as typeof setState;
      return { remove: jest.fn() } as never;
    });
  renderHook(() => useTrackingCatchUp(true));
  expect(mockSync.syncSites).toHaveBeenCalledTimes(1);

  goTo('Chapter');
  goTo('Chapter');
  expect(mockSync.onReaderLeft).not.toHaveBeenCalled();
  goTo('Novel');
  goTo('Library');
  expect(mockSync.onReaderLeft).toHaveBeenCalledTimes(1);

  setState('background');
  expect(mockSync.sendToSites).toHaveBeenCalledTimes(1);
  setState('active');
  expect(mockSync.syncSites).toHaveBeenCalledTimes(2);
});
