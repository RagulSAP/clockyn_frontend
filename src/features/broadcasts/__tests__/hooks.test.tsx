import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { ToastProvider } from '@/components/ui';
import { queryKeys } from '@/lib/query/queryKeys';
import { signOut } from '@/store/auth';
import { ThemeProvider } from '@/theme';

import { signInTestAdmin } from '../../settings/__tests__/testHelpers';
import { UNREAD_REFETCH_MS, useBroadcastInbox, useBroadcastMessage, useBroadcastReadActions, useBroadcastUnreadCount } from '../hooks/useBroadcasts';
import { page } from './helpers';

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

let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <ThemeProvider>
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  </ThemeProvider>
);

beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  signInTestAdmin();
  mockUnread.mockResolvedValue(2);
  mockRead.mockResolvedValue(undefined);
  mockReadAll.mockResolvedValue(2);
});

describe('useBroadcastUnreadCount', () => {
  it('reads the count with the ids of the session and polls every minute', async () => {
    const { result } = await renderHook(() => useBroadcastUnreadCount(), { wrapper });
    await waitFor(() => expect(result.current.count).toBe(2));
    expect(mockUnread).toHaveBeenCalledWith('user-1', 'org-1');
    expect(UNREAD_REFETCH_MS).toBeLessThanOrEqual(60_000);
    const q = client.getQueryCache().find({ queryKey: queryKeys.broadcasts.unread('user-1', 'org-1') });
    expect(q?.observers[0]?.options.refetchInterval).toBe(UNREAD_REFETCH_MS);
  });

  it('is 0 and silent while signed out', async () => {
    await signOut().catch(() => undefined);
    const { result } = await renderHook(() => useBroadcastUnreadCount(), { wrapper });
    expect(result.current.count).toBe(0);
    expect(mockUnread).not.toHaveBeenCalled();
  });

  it('keeps the last known count when a refresh fails', async () => {
    const { result } = await renderHook(() => useBroadcastUnreadCount(), { wrapper });
    await waitFor(() => expect(result.current.count).toBe(2));
    mockUnread.mockRejectedValue(new Error('offline'));
    await act(async () => {
      await result.current.refetch();
    });
    expect(result.current.count).toBe(2);
  });
});

describe('useBroadcastInbox', () => {
  it('pages by before_id until the server has no more', async () => {
    mockInbox.mockResolvedValueOnce(page(['a', 'b'], 9)).mockResolvedValueOnce(page(['c'], null));
    const { result } = await renderHook(() => useBroadcastInbox(), { wrapper });
    await waitFor(() => expect(result.current.items.map((m) => m.id)).toEqual(['a', 'b']));
    expect(mockInbox).toHaveBeenLastCalledWith('user-1', 'org-1', { beforeId: undefined });
    expect(result.current.hasNextPage).toBe(true);
    await act(async () => {
      await result.current.fetchNextPage();
    });
    expect(mockInbox).toHaveBeenLastCalledWith('user-1', 'org-1', { beforeId: 9 });
    await waitFor(() => expect(result.current.items.map((m) => m.id)).toEqual(['a', 'b', 'c']));
    expect(result.current.hasNextPage).toBe(false);
  });
});

describe('read actions (optimistic)', () => {
  const setup = async () => {
    mockInbox.mockResolvedValue(page(['a', 'b'], null, (id) => ({ read: id === 'b' })));
    const inbox = await renderHook(() => ({ inbox: useBroadcastInbox(), unread: useBroadcastUnreadCount(), actions: useBroadcastReadActions() }), { wrapper });
    await waitFor(() => expect(inbox.result.current.unread.count).toBe(2));
    await waitFor(() => expect(inbox.result.current.inbox.items).toHaveLength(2));
    return inbox.result;
  };

  it('marking one message read flips it and drops the badge by one at once', async () => {
    let release: () => void = () => undefined;
    mockRead.mockImplementation(() => new Promise<void>((r) => (release = r)));
    const result = await setup();
    mockUnread.mockResolvedValue(1);
    await act(async () => result.current.actions.markOne('a'));
    await waitFor(() => expect(result.current.inbox.items.find((m) => m.id === 'a')?.read).toBe(true));
    expect(result.current.unread.count).toBe(1);
    expect(mockRead).toHaveBeenCalledWith('user-1', 'org-1', 'a');
    await act(async () => release());
  });

  it('a message that was already read does not change the count', async () => {
    const result = await setup();
    await act(async () => result.current.actions.markOne('b'));
    await waitFor(() => expect(mockRead).toHaveBeenCalledWith('user-1', 'org-1', 'b'));
    expect(result.current.unread.count).toBe(2);
  });

  it('a failed mark-read rolls the message and the count back', async () => {
    mockRead.mockRejectedValue(new Error('boom'));
    const result = await setup();
    await act(async () => result.current.actions.markOne('a'));
    await waitFor(() => expect(mockRead).toHaveBeenCalled());
    await waitFor(() => expect(result.current.inbox.items.find((m) => m.id === 'a')?.read).toBe(false));
    await waitFor(() => expect(result.current.unread.count).toBe(2));
  });

  it('mark all read zeroes the badge and every message, then re-reads the server', async () => {
    const result = await setup();
    mockUnread.mockResolvedValue(0); // what the server answers once it has applied the change
    mockInbox.mockResolvedValue(page(['a', 'b'], null, () => ({ read: true })));
    await act(async () => result.current.actions.markAll());
    await waitFor(() => expect(result.current.inbox.items.every((m) => m.read)).toBe(true));
    expect(mockReadAll).toHaveBeenCalledWith('user-1', 'org-1');
    await waitFor(() => expect(result.current.unread.count).toBe(0));
  });

  it('a failed mark-all rolls everything back', async () => {
    mockReadAll.mockRejectedValue(new Error('boom'));
    const result = await setup();
    await act(async () => result.current.actions.markAll());
    await waitFor(() => expect(mockReadAll).toHaveBeenCalled());
    await waitFor(() => expect(result.current.inbox.items.find((m) => m.id === 'a')?.read).toBe(false));
    await waitFor(() => expect(result.current.unread.count).toBe(2));
  });
});

describe('useBroadcastMessage', () => {
  it('finds a message on the first page', async () => {
    mockInbox.mockResolvedValue(page(['a', 'b']));
    const { result } = await renderHook(() => useBroadcastMessage('b'), { wrapper });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('found'));
    expect(result.current.status === 'found' && result.current.message.id).toBe('b');
  });

  it('walks the next pages for a message that is not loaded yet (deep link / push tap)', async () => {
    mockInbox.mockResolvedValueOnce(page(['a'], 3)).mockResolvedValueOnce(page(['b'], 2)).mockResolvedValueOnce(page(['target'], null));
    const { result } = await renderHook(() => useBroadcastMessage('target'), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('found'));
    expect(mockInbox).toHaveBeenCalledTimes(3);
    expect(mockInbox).toHaveBeenLastCalledWith('user-1', 'org-1', { beforeId: 2 });
  });

  it('reports a message that is not in the inbox (deleted / not mine) as missing once all pages are loaded', async () => {
    mockInbox.mockResolvedValueOnce(page(['a'], 3)).mockResolvedValueOnce(page(['b'], null));
    const { result } = await renderHook(() => useBroadcastMessage('gone'), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('missing'));
  });

  it('stops after 10 pages instead of walking an endless inbox', async () => {
    mockInbox.mockImplementation(async () => page(['x'], 1));
    const { result } = await renderHook(() => useBroadcastMessage('never'), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('missing'));
    expect(mockInbox).toHaveBeenCalledTimes(10);
  });

  it('shows an error with a retry when the inbox cannot be loaded', async () => {
    mockInbox.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(page(['a']));
    const { result } = await renderHook(() => useBroadcastMessage('a'), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('error'));
    await act(async () => {
      if (result.current.status === 'error') result.current.retry();
    });
    await waitFor(() => expect(result.current.status).toBe('found'));
  });
});
