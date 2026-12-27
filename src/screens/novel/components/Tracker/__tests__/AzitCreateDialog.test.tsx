import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import type { NovelInfo } from '@database/types';
import type { AzitAuth } from '@services/Trackers/azit';
import AzitCreateDialog from '../AzitCreateDialog';

const mockPrepare = jest.fn();
const mockCreate = jest.fn();
const mockFind = jest.fn();

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@hooks/persisted', () => ({
  useTheme: () => ({ primary: '#006666' }),
}));
jest.mock('@services/Trackers/azitCreate', () => ({
  prepareCreation: (...args: unknown[]) => mockPrepare(...args),
  createInAzit: (...args: unknown[]) => mockCreate(...args),
  findCandidates: (...args: unknown[]) => mockFind(...args),
  toList: (text: string) =>
    text
      .split(',')
      .map(item => item.trim())
      .filter(Boolean),
}));
jest.mock('@plugins/pluginManager', () => ({ getPlugin: () => undefined }));
jest.mock('@utils/showToast', () => ({ showToast: jest.fn() }));

const auth = { accessToken: 'a' } as AzitAuth;
const novel = { id: 7, pluginId: 'site', name: 'Novel' } as NovelInfo;
const draft = {
  form: {
    title: 'Novel',
    altTitles: ['Other'],
    cover: undefined,
    description: 'Text',
    authors: ['Ann'],
    genres: ['Action'],
    status: 'current',
    chapter: 4,
    score: 85,
  },
  covers: [],
  similar: [
    {
      id: 2,
      title: 'Novel 2',
      coverImage: '',
      type: 'Novel',
      status: null,
      progress: 0,
      theirName: 'Novel II',
    },
  ],
  siteName: 'Site',
  request: {},
};
const onLinked = jest.fn();
const open = async (waitsFor: string | RegExp = 'Create and track') => {
  render(
    <AzitCreateDialog
      auth={auth}
      novel={novel}
      onDismiss={jest.fn()}
      onLinked={onLinked}
    />,
  );
  await screen.findByText(waitsFor);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPrepare.mockResolvedValue(draft);
  mockCreate.mockResolvedValue({ created: true, hasCover: true });
});

it('creates only once the type is picked, with the form as it was left', async () => {
  await open();
  fireEvent.press(screen.getByText('Create and track'));
  expect(mockCreate).not.toHaveBeenCalled();

  fireEvent.press(screen.getByText('Web novel'));
  fireEvent.changeText(screen.getAllByDisplayValue('4')[0], '5');
  fireEvent.changeText(screen.getAllByDisplayValue('Ann')[0], 'Ann, Bob');
  fireEvent.press(screen.getByText('Create and track'));

  await waitFor(() => expect(onLinked).toHaveBeenCalled());
  expect(mockCreate.mock.calls[0][3]).toMatchObject({
    title: 'Novel',
    type: 'web_novel',
    chapter: 5,
    score: 85,
    authors: ['Ann', 'Bob'],
    altTitles: ['Other'],
  });
  expect(mockCreate.mock.calls[0][4]).toBeUndefined();
  expect(onLinked).toHaveBeenCalled();
});

it('links to a close title instead', async () => {
  await open();
  expect(screen.getByText('Close to “Novel II”')).toBeTruthy();
  fireEvent.press(screen.getByText('Link this one'));
  await waitFor(() => expect(onLinked).toHaveBeenCalled());
  expect(mockCreate.mock.calls[0][4]).toBe(2);
});

it('looks for close titles again when the name changes', async () => {
  mockFind.mockResolvedValue({ existing: undefined, similar: [] });
  await open();
  const title = screen.getAllByDisplayValue('Novel')[0];
  fireEvent.changeText(title, 'Renamed');
  fireEvent(screen.getAllByDisplayValue('Renamed')[0], 'blur');
  await waitFor(() =>
    expect(screen.queryAllByText('Link this one').length).toBe(0),
  );
  expect(mockFind.mock.calls[0][2]).toBe('Renamed');
});

it('refuses a date that is not one', async () => {
  mockPrepare.mockResolvedValue({
    ...draft,
    form: { ...draft.form, type: 'novel', startedOn: '2026-02-30' },
  });
  await open();
  expect(screen.getByText('Use the format YYYY-MM-DD')).toBeTruthy();
  fireEvent.press(screen.getByText('Create and track'));
  expect(mockCreate).not.toHaveBeenCalled();
});

it('says what went wrong and can try again', async () => {
  mockPrepare.mockRejectedValueOnce(new Error('Paused'));
  await open(/Paused/);
  fireEvent.press(screen.getByText('Try again'));
  expect(await screen.findByText('Create and track')).toBeTruthy();
});
