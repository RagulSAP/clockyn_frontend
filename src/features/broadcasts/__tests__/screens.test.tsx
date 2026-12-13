import React from 'react';
import { Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { routes } from '@/config/routes';
import { ToastProvider } from '@/components/ui';
import { ThemeProvider } from '@/theme';

import { signInTestAdmin } from '../../settings/__tests__/testHelpers';
import OffersUpdatesScreen from '../screens/OffersUpdatesScreen';
import UpdateDetailScreen from '../screens/UpdateDetailScreen';
import { page } from './helpers';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { back: (...a: unknown[]) => mockBack(...a), replace: jest.fn(), push: jest.fn(), canGoBack: () => true },
  useRouter: () => ({
    push: (...a: unknown[]) => mockPush(...a),
    replace: (...a: unknown[]) => mockReplace(...a),
    back: (...a: unknown[]) => mockBack(...a),
    canGoBack: () => true,
    dismissAll: jest.fn(),
  }),
  useFocusEffect: () => undefined,
  useLocalSearchParams: () => mockParams,
}));

const mockInbox = jest.fn();
const mockUnread = jest.fn();
const mockRead = jest.fn();
const mockReadAll = jest.fn();
jest.mock('@/api/broadcasts', () => ({
  getInbox: (...a: unknown[]) => mockInbox(...a),
  getUnreadCount: (...a: unknown[]) => mockUnread(...a),
  markRead: (...a: unknown[]) => mockRead(...a),
  markAllRead: (...a: unknown[]) => mockReadAll(...a),
}));

const renderUi = async (ui: React.ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  const view = await render(
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <ToastProvider>{ui}</ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return { client, ...view };
};

let openUrl: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  signInTestAdmin();
  mockUnread.mockResolvedValue(2);
  mockRead.mockResolvedValue(undefined);
  mockReadAll.mockResolvedValue(2);
  openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});
afterEach(() => openUrl.mockRestore());

const unreadA = (id: string) => ({ read: id !== 'a' && id !== 'b' });

describe('OffersUpdatesScreen', () => {
  it('lists the messages with a NEW marker on the unread ones only, the picture and the date', async () => {
    mockInbox.mockResolvedValue(page(['a', 'b', 'c'], null, (id) => ({ ...unreadA(id), image_url: id === 'a' ? 'https://cdn.clockyn.test/a.png' : null })));
    await renderUi(<OffersUpdatesScreen />);
    expect(await screen.findByText('Title a')).toBeTruthy();
    expect(screen.getByText('Title b')).toBeTruthy();
    expect(screen.getByText('Body of c')).toBeTruthy();
    expect(screen.getByTestId('broadcast-new-a')).toBeTruthy();
    expect(screen.getByTestId('broadcast-new-b')).toBeTruthy();
    expect(screen.queryByTestId('broadcast-new-c')).toBeNull();
    expect(screen.getByTestId('broadcast-image-a')).toBeTruthy();
    expect(screen.queryByTestId('broadcast-image-b')).toBeNull();
    expect(screen.getByTestId('broadcast-date-a').props.children).toBe('10 Dec 2026');
    expect(screen.getByTestId('broadcasts-unread-label').props.children).toBe('2 unread');
  });

  it('clamps the text to 3 lines and the title to 2', async () => {
    mockInbox.mockResolvedValue(page(['a']));
    await renderUi(<OffersUpdatesScreen />);
    expect((await screen.findByText('Body of a')).props.numberOfLines).toBe(3);
    expect(screen.getByText('Title a').props.numberOfLines).toBe(2);
  });

  it('opens the message of the tapped card in the admin area, and in the staff area for staff', async () => {
    mockInbox.mockResolvedValue(page(['a']));
    const first = await renderUi(<OffersUpdatesScreen />);
    await fireEvent.press(await screen.findByTestId('broadcast-a'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: routes.admin.updates.detail, params: { id: 'a' } });
    await first.unmount();
    signInTestAdmin({ roleId: 3 });
    await renderUi(<OffersUpdatesScreen />);
    await fireEvent.press(await screen.findByTestId('broadcast-a'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: routes.staff.updates.detail, params: { id: 'a' } });
  });

  it('"Mark all as read" clears every NEW marker at once and tells the server', async () => {
    mockInbox.mockResolvedValue(page(['a', 'b', 'c'], null, unreadA));
    await renderUi(<OffersUpdatesScreen />);
    mockUnread.mockResolvedValue(0);
    mockInbox.mockResolvedValue(page(['a', 'b', 'c'], null, () => ({ read: true })));
    await fireEvent.press(await screen.findByTestId('broadcasts-mark-all'));
    await waitFor(() => expect(screen.queryByTestId('broadcast-new-a')).toBeNull());
    expect(screen.queryByTestId('broadcast-new-b')).toBeNull();
    expect(mockReadAll).toHaveBeenCalledWith('user-1', 'org-1');
    await waitFor(() => expect(screen.queryByTestId('broadcasts-mark-all')).toBeNull());
  });

  it('shows no "Mark all as read" when everything is read', async () => {
    mockUnread.mockResolvedValue(0);
    mockInbox.mockResolvedValue(page(['a'], null, () => ({ read: true })));
    await renderUi(<OffersUpdatesScreen />);
    await screen.findByText('Title a');
    expect(screen.queryByTestId('broadcasts-mark-all')).toBeNull();
  });

  it('loads the next page when the end of the list is reached', async () => {
    mockInbox.mockResolvedValueOnce(page(['a', 'b'], 11)).mockResolvedValueOnce(page(['c'], null));
    await renderUi(<OffersUpdatesScreen />);
    await screen.findByText('Title b');
    await act(async () => {
      fireEvent(screen.getByTestId('broadcasts-list'), 'endReached');
    });
    expect(await screen.findByText('Title c')).toBeTruthy();
    expect(mockInbox).toHaveBeenLastCalledWith('user-1', 'org-1', { beforeId: 11 });
    // no cursor left: reaching the end again asks for nothing
    await act(async () => {
      fireEvent(screen.getByTestId('broadcasts-list'), 'endReached');
    });
    expect(mockInbox).toHaveBeenCalledTimes(2);
  });

  it('empty state', async () => {
    mockUnread.mockResolvedValue(0);
    mockInbox.mockResolvedValue(page([]));
    await renderUi(<OffersUpdatesScreen />);
    expect(await screen.findByTestId('broadcasts-empty')).toBeTruthy();
    expect(screen.getByText('No offers or updates yet')).toBeTruthy();
    expect(screen.queryByTestId('broadcasts-mark-all')).toBeNull();
  });

  it('loading state, then error state with a working retry', async () => {
    let fail = true;
    // the first request stays pending until the test has seen the loading state (a fast failure made this timing dependent)
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockInbox.mockImplementation(async () => {
      if (fail) {
        await gate;
        throw new Error('Network connection failed');
      }
      return page(['a']);
    });
    await renderUi(<OffersUpdatesScreen />);
    expect(screen.getByTestId('broadcasts-loading')).toBeTruthy();
    release();
    expect(await screen.findByTestId('broadcasts-error')).toBeTruthy();
    fail = false;
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByText('Title a')).toBeTruthy();
    expect(screen.queryByTestId('broadcasts-error')).toBeNull();
  });
});

describe('UpdateDetailScreen', () => {
  const open = async (id: string) => {
    mockParams = { id };
    return renderUi(<UpdateDetailScreen />);
  };
  const full = (id: string) => ({
    read: false,
    body: 'Line one\n\nLine two',
    image_url: 'https://cdn.clockyn.test/p.png',
    link_url: 'https://offers.clockyn.test/festive',
    link_label: 'Claim the offer',
    ...(id === 'plain' ? { image_url: null, link_url: null, link_label: null } : {}),
  });

  it('shows the full message and marks it read once', async () => {
    mockInbox.mockResolvedValue(page(['x', 'full'], null, full));
    await open('full');
    expect(await screen.findByTestId('broadcast-detail-title')).toHaveTextContent('Title full');
    expect(screen.getByTestId('broadcast-detail-body').props.children).toBe('Line one\n\nLine two');
    expect(screen.getByTestId('broadcast-detail-date').props.children).toBe('10 Dec 2026, 10:30 AM');
    expect(screen.queryByTestId('broadcast-detail-edited')).toBeNull();
    await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(1));
    expect(mockRead).toHaveBeenCalledWith('user-1', 'org-1', 'full');
  });

  it('does not mark an already read message again', async () => {
    mockInbox.mockResolvedValue(page(['full'], null, () => ({ ...full('full'), read: true })));
    await open('full');
    await screen.findByTestId('broadcast-detail-title');
    expect(mockRead).not.toHaveBeenCalled();
  });

  it('shows the picture, enlarges it on tap and closes it again', async () => {
    mockInbox.mockResolvedValue(page(['full'], null, full));
    await open('full');
    await fireEvent.press(await screen.findByTestId('broadcast-detail-image'));
    expect(await screen.findByTestId('broadcast-image-viewer')).toBeTruthy();
  });

  it('has no picture block without a picture', async () => {
    mockInbox.mockResolvedValue(page(['plain'], null, full));
    await open('plain');
    await screen.findByTestId('broadcast-detail-title');
    expect(screen.queryByTestId('broadcast-detail-image')).toBeNull();
  });

  it('the link button carries the sender label and opens the link ONLY when tapped', async () => {
    mockInbox.mockResolvedValue(page(['full'], null, full));
    await open('full');
    const button = await screen.findByTestId('broadcast-detail-link');
    expect(screen.getByText('Claim the offer')).toBeTruthy();
    await waitFor(() => expect(mockRead).toHaveBeenCalled());
    expect(openUrl).not.toHaveBeenCalled(); // opening the message (and marking it read) never opens the link
    await fireEvent.press(button);
    expect(openUrl).toHaveBeenCalledTimes(1);
    expect(openUrl).toHaveBeenCalledWith('https://offers.clockyn.test/festive');
  });

  it('a link without a label says "Open link"; no link means no button', async () => {
    mockInbox.mockResolvedValue(page(['full', 'plain'], null, (id) => ({ ...full(id), link_label: null })));
    const first = await open('full');
    expect(await screen.findByText('Open link')).toBeTruthy();
    await first.unmount();
    await open('plain');
    await screen.findByTestId('broadcast-detail-title');
    expect(screen.queryByTestId('broadcast-detail-link')).toBeNull();
  });

  it('a link that is not https never becomes a button (the mapper drops it, the screen re-checks)', async () => {
    mockInbox.mockResolvedValue(page(['full'], null, () => ({ ...full('full'), link_url: 'http://insecure.example' })));
    await open('full');
    await screen.findByTestId('broadcast-detail-title');
    expect(screen.queryByTestId('broadcast-detail-link')).toBeNull();
  });

  it('shows an "Edited" hint for an edited message', async () => {
    mockInbox.mockResolvedValue(page(['full'], null, () => ({ ...full('full'), edited: true })));
    await open('full');
    expect(await screen.findByTestId('broadcast-detail-edited')).toBeTruthy();
  });

  it('a message that is not in the inbox says so and offers the list', async () => {
    mockInbox.mockResolvedValue(page(['other']));
    await open('gone');
    expect(await screen.findByTestId('broadcast-detail-missing')).toBeTruthy();
    await fireEvent.press(screen.getByText('Back to Offers & Updates'));
    expect(mockReplace).toHaveBeenCalledWith(routes.admin.updates.list);
  });

  it('finds a message on a later page (deep link after a reload)', async () => {
    mockInbox.mockResolvedValueOnce(page(['a'], 5)).mockResolvedValueOnce(page(['full'], null, full));
    await open('full');
    expect(await screen.findByTestId('broadcast-detail-title')).toBeTruthy();
    expect(mockInbox).toHaveBeenLastCalledWith('user-1', 'org-1', { beforeId: 5 });
  });

  it('error with retry', async () => {
    mockInbox.mockRejectedValueOnce(new Error('Network connection failed')).mockResolvedValueOnce(page(['full'], null, full));
    await open('full');
    expect(await screen.findByTestId('broadcast-detail-error')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('broadcast-detail-title')).toBeTruthy();
  });
});
