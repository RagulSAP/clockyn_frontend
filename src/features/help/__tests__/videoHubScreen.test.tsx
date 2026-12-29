import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { STORAGE_KEYS, getString, setString, storageKeyFor, getJSON } from '@/lib/storage';
import type { SupportVideo } from '@/types/api/support';

import { renderScreen, signInTestAdmin } from '../../settings/__tests__/testHelpers';
import VideoHubScreen from '../screens/VideoHubScreen';

jest.mock('expo-router', () => ({
  Redirect: () => null,
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true },
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true, dismissAll: jest.fn() }),
  useFocusEffect: () => undefined,
  useLocalSearchParams: () => ({}),
}));

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const mockListVideos = jest.fn();
const mockRecordView = jest.fn();
jest.mock('@/api', () => ({
  supportApi: {
    listSupportVideos: (...a: unknown[]) => mockListVideos(...a),
    recordVideoView: (...a: unknown[]) => mockRecordView(...a),
  },
}));

jest.mock('expo-video', () => {
  const { View } = jest.requireActual('react-native');
  const ReactActual = jest.requireActual('react');
  return {
    useVideoPlayer: () => ({ status: 'loading', play: jest.fn(), addListener: () => ({ remove: jest.fn() }) }),
    VideoView: () => ReactActual.createElement(View, { testID: 'video-view' }),
  };
});

const video = (id: string, name: string, extra: Partial<SupportVideo> = {}): SupportVideo => ({
  id,
  name,
  url: `https://bucket.example.com/guide/${id}.mp4?sig=1`,
  durationSeconds: null,
  thumbnailUrl: null,
  description: null,
  createdAt: null,
  ...extra,
});

const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockRecordView.mockResolvedValue(undefined);
  signInTestAdmin();
});

describe('Video Hub cards and list', () => {
  it('shows cards by default, with the length of each video and the totals', async () => {
    mockListVideos.mockResolvedValue([
      video('1', 'Getting started', { durationSeconds: 125, description: 'Set up your company in minutes' }),
      video('2', 'Mark attendance', { durationSeconds: 61 }),
    ]);
    await renderScreen(<VideoHubScreen />);
    expect(await screen.findByTestId('video-hub-cards')).toBeTruthy();
    expect(screen.queryByTestId('video-hub-list')).toBeNull();
    expect(screen.getByText('2:05')).toBeTruthy();
    expect(screen.getByText('1:01')).toBeTruthy();
    expect(screen.getByText('Set up your company in minutes')).toBeTruthy();
    expect(screen.getByTestId('video-hub-summary')).toHaveTextContent('2 videos · 3 min');
  });

  it('shows no length when it is unknown, and a plain "1 video" total', async () => {
    mockListVideos.mockResolvedValue([video('1', 'Getting started')]);
    await renderScreen(<VideoHubScreen />);
    expect(await screen.findByText('Getting started')).toBeTruthy();
    expect(screen.queryByTestId('video-duration-1')).toBeNull();
    expect(screen.getByTestId('video-hub-summary')).toHaveTextContent(/^1 video$/);
  });

  it('switches to the list, remembers the choice, and plays from a row', async () => {
    mockListVideos.mockResolvedValue([video('1', 'Getting started', { durationSeconds: 125 })]);
    await renderScreen(<VideoHubScreen />);
    await screen.findByTestId('video-hub-cards');
    await fireEvent.press(screen.getByText('List'));
    expect(await screen.findByTestId('video-hub-list')).toBeTruthy();
    expect(screen.queryByTestId('video-hub-cards')).toBeNull();
    expect(screen.getByText('2:05')).toBeTruthy();
    await waitFor(async () => expect(await getString(STORAGE_KEYS.videoHubView)).toBe('list'));
    await fireEvent.press(screen.getByTestId('video-1'));
    expect(await screen.findByTestId('video-player')).toBeTruthy();
  });

  it('opens in the list when that was the saved choice', async () => {
    await setString(STORAGE_KEYS.videoHubView, 'list');
    mockListVideos.mockResolvedValue([video('1', 'Getting started')]);
    await renderScreen(<VideoHubScreen />);
    expect(await screen.findByTestId('video-hub-list')).toBeTruthy();
  });

  it('shows the length in the player header', async () => {
    mockListVideos.mockResolvedValue([video('1', 'Getting started', { durationSeconds: 125 })]);
    await renderScreen(<VideoHubScreen />);
    await fireEvent.press(await screen.findByTestId('video-1'));
    expect(await screen.findByText('Guide video · 2:05')).toBeTruthy();
  });
});

describe('Video Hub New and Watched tags', () => {
  it('marks only recently added videos as new', async () => {
    mockListVideos.mockResolvedValue([video('1', 'Fresh one', { createdAt: daysAgo(2) }), video('2', 'Old one', { createdAt: daysAgo(90) }), video('3', 'No date')]);
    await renderScreen(<VideoHubScreen />);
    await screen.findByText('Fresh one');
    expect(screen.getByTestId('video-new-1')).toBeTruthy();
    expect(screen.queryByTestId('video-new-2')).toBeNull();
    expect(screen.queryByTestId('video-new-3')).toBeNull();
  });

  it('ticks a video once it has been opened, and keeps the tick for this user', async () => {
    mockListVideos.mockResolvedValue([video('1', 'Getting started'), video('2', 'Mark attendance')]);
    await renderScreen(<VideoHubScreen />);
    expect(screen.queryByTestId('video-watched-1')).toBeNull();
    await fireEvent.press(await screen.findByTestId('video-1'));
    await fireEvent.press(await screen.findByTestId('video-player-close'));
    expect(await screen.findByTestId('video-watched-1')).toBeTruthy();
    expect(screen.queryByTestId('video-watched-2')).toBeNull();
    await waitFor(async () => expect(await getJSON<string[]>(storageKeyFor(STORAGE_KEYS.videoHubWatched, 'user-1'))).toEqual(['1']));
  });

  it('shows the tick from an earlier visit', async () => {
    await AsyncStorage.setItem(storageKeyFor(STORAGE_KEYS.videoHubWatched, 'user-1'), JSON.stringify(['2']));
    mockListVideos.mockResolvedValue([video('1', 'Getting started'), video('2', 'Mark attendance')]);
    await renderScreen(<VideoHubScreen />);
    expect(await screen.findByTestId('video-watched-2')).toBeTruthy();
    expect(screen.queryByTestId('video-watched-1')).toBeNull();
  });
});

describe('Video Hub search', () => {
  const many = Array.from({ length: 7 }, (_, i) => video(String(i + 1), i === 3 ? 'Salary slips' : `Guide ${i + 1}`));

  it('only offers search when there are enough videos', async () => {
    mockListVideos.mockResolvedValue([video('1', 'Getting started'), video('2', 'Mark attendance')]);
    await renderScreen(<VideoHubScreen />);
    await screen.findByText('Getting started');
    expect(screen.queryByTestId('video-hub-search')).toBeNull();
  });

  it('filters by name and says so when nothing matches', async () => {
    mockListVideos.mockResolvedValue(many);
    await renderScreen(<VideoHubScreen />);
    const box = await screen.findByTestId('video-hub-search');
    await fireEvent.changeText(box, 'salary');
    expect(await screen.findByText('Salary slips')).toBeTruthy();
    expect(screen.queryByText('Guide 1')).toBeNull();
    await fireEvent.changeText(box, 'zzzz');
    expect(await screen.findByText('No videos match')).toBeTruthy();
  });
});
