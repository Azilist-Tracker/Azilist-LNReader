import { fireEvent, render, screen } from '@testing-library/react-native';
import { MMKVStorage, setMMKVObject } from '@utils/mmkv/mmkv';
import { getAzitSites } from '@services/Trackers/azitSites';
import AzitSitesScreen from '../AzitSitesScreen';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@hooks/persisted', () => ({
  useTheme: () => ({ primary: '#006666' }),
  useAppSettings: () => ({}),
}));
jest.mock('@services/backgroundTasks', () => ({
  backgroundTasks: { enqueue: jest.fn() },
}));
jest.mock('@services/Trackers/readingList', () => ({
  forgetReadingList: jest.fn(),
}));
jest.mock('@utils/showToast', () => ({ showToast: jest.fn() }));

const login = (name: string, host: string) => ({
  name,
  auth: {
    accessToken: 'token',
    meta: { server: `http://${host}`, instanceId: host, username: 'reader' },
  },
});
const open = (count: number) => {
  setMMKVObject('TRACKERS', {
    Azit: login('Azit', 'one.test'),
    ...(count > 1 ? { 'Azit-2': login('Azit-2', 'two.test') } : {}),
  });
  render(
    <AzitSitesScreen
      navigation={{ goBack: jest.fn() } as any}
      route={{} as any}
    />,
  );
};
const names = () => getAzitSites().map(({ label }) => label);

beforeEach(() => MMKVStorage.clearAll());

it('stays plain with one site', () => {
  open(1);
  fireEvent.press(screen.getByLabelText('one.test, reader'));
  expect(screen.getByLabelText('Test the connection')).toBeTruthy();
  expect(screen.queryByLabelText('Move up')).toBeNull();
  expect(screen.queryByLabelText('Move down')).toBeNull();
});

it('moves, renames, turns off and disconnects a site', () => {
  open(2);
  fireEvent.press(screen.getByLabelText('two.test, reader'));
  fireEvent.press(screen.getByLabelText('Move up'));
  expect(names()).toEqual(['two.test', 'one.test']);

  fireEvent.press(screen.getByLabelText('two.test, Main site • reader'));
  fireEvent.press(screen.getByLabelText('Rename'));
  fireEvent.changeText(screen.getAllByDisplayValue('')[0], 'Friend');
  fireEvent.press(screen.getByText('Save'));
  expect(names()).toEqual(['Friend', 'one.test']);

  fireEvent.press(screen.getByLabelText('Use Friend'));
  expect(getAzitSites()[0].isOn).toBe(false);

  fireEvent.press(screen.getByLabelText('Friend, Off • reader • two.test'));
  fireEvent.press(screen.getByLabelText('Disconnect'));
  fireEvent.press(screen.getAllByText('Disconnect').at(-1)!);
  expect(names()).toEqual(['one.test']);
});
