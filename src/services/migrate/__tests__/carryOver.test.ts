import type { NovelInfo } from '@database/types';
import {
  defaultNovelSettings,
  novelPersistence,
} from '@hooks/persisted/useNovel/store-helper/contracts';
import { carryOverNovel } from '../carryOver';

const mockGetNovelByPath = jest.fn();
const mockSetDuplicateRule = jest.fn();
const mockMoveLinks = jest.fn();

jest.mock('@database/queries/NovelQueries', () => ({
  getNovelByPath: (...args: unknown[]) => mockGetNovelByPath(...args),
}));
jest.mock('@database/queries/ChapterMarkQueries', () => ({
  setDuplicateRule: (...args: unknown[]) => mockSetDuplicateRule(...args),
}));
jest.mock('@services/Trackers/trackLinks', () => ({
  moveLinks: (...args: unknown[]) => mockMoveLinks(...args),
}));

const data = {
  pluginId: 'new',
  fromNovel: { id: 1 } as NovelInfo,
  toNovelPath: '/new',
};

beforeEach(() => {
  jest.clearAllMocks();
});

it('moves the tracker links and marks the copies again', async () => {
  mockGetNovelByPath.mockReturnValue({ id: 2, pluginId: 'new', path: '/new' });
  novelPersistence.writeSettings(
    { pluginId: 'new', novelPath: '/new' },
    { ...defaultNovelSettings, hideDuplicates: 'first' },
  );
  await carryOverNovel(data);
  expect(mockGetNovelByPath).toHaveBeenCalledWith('/new', 'new');
  expect(mockMoveLinks).toHaveBeenCalledWith(1, 2);
  expect(mockSetDuplicateRule).toHaveBeenCalledWith(
    2,
    expect.objectContaining({ keep: 'first' }),
  );
});

it('leaves everything in place when the migration made no novel', async () => {
  mockGetNovelByPath.mockReturnValue(undefined);
  await carryOverNovel(data);
  expect(mockMoveLinks).not.toHaveBeenCalled();
  expect(mockSetDuplicateRule).not.toHaveBeenCalled();
});
