import { useCallback, useEffect, useMemo } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { broadcastsApi } from '@/api';
import { useToast } from '@/components/ui';
import { getErrorMessage } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/queryKeys';
import { useOrgId, useUserId } from '@/store/auth';
import type { BroadcastMessage } from '@/types/api/broadcasts';
import {
  findMessage,
  flattenInbox,
  markAllReadInInbox,
  markReadInInbox,
  MAX_DETAIL_PAGES,
  unreadAfterRead,
  type InboxData,
} from '../utils/updates';

/** How often the unread count is read again while the app is open (also on focus / foreground / push, see Bootstrap). */
export const UNREAD_REFETCH_MS = 60_000;

/** Ids come from the signed-in session only; `enabled` is false while signed out. */
function useScope(): { userId: string; orgId: string; enabled: boolean } {
  const userId = useUserId();
  const orgId = useOrgId();
  return { userId, orgId, enabled: userId !== '' && orgId !== '' };
}

/** Unread messages of the signed-in user (menu badge). Re-read every minute, on tab focus (web) and by the push / foreground sync. */
export function useBroadcastUnreadCount(): { count: number; refetch: () => Promise<unknown> } {
  const { userId, orgId, enabled } = useScope();
  const q = useQuery({
    queryKey: queryKeys.broadcasts.unread(userId, orgId),
    queryFn: () => broadcastsApi.getUnreadCount(userId, orgId),
    enabled,
    retry: false,
    staleTime: 15_000,
    refetchInterval: UNREAD_REFETCH_MS,
  });
  // a failed count shows no badge rather than a wrong one; the last good value stays while a refresh fails
  return { count: enabled ? (q.data ?? 0) : 0, refetch: q.refetch };
}

/** The inbox, newest first, paged by `before_id`. */
export function useBroadcastInbox() {
  const { userId, orgId, enabled } = useScope();
  const q = useInfiniteQuery({
    queryKey: queryKeys.broadcasts.inbox(userId, orgId),
    queryFn: ({ pageParam }) => broadcastsApi.getInbox(userId, orgId, { beforeId: pageParam }),
    initialPageParam: undefined as number | null | undefined,
    getNextPageParam: (last) => last.nextBeforeId ?? undefined,
    enabled,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const items = useMemo(() => flattenInbox(q.data), [q.data]);
  return { ...q, items };
}

type Snapshot = { inbox: InboxData | undefined; unread: number | undefined };

/** Optimistic read updates of the inbox + unread count with rollback on failure. */
function useReadMutations() {
  const { userId, orgId } = useScope();
  const queryClient = useQueryClient();
  const toast = useToast();
  const inboxKey = queryKeys.broadcasts.inbox(userId, orgId);
  const unreadKey = queryKeys.broadcasts.unread(userId, orgId);

  const snapshot = useCallback(async (): Promise<Snapshot> => {
    await Promise.all([queryClient.cancelQueries({ queryKey: inboxKey }), queryClient.cancelQueries({ queryKey: unreadKey })]);
    return { inbox: queryClient.getQueryData<InboxData>(inboxKey), unread: queryClient.getQueryData<number>(unreadKey) };
  }, [queryClient, inboxKey, unreadKey]);

  const rollback = useCallback(
    (s: Snapshot | undefined) => {
      if (!s) return;
      queryClient.setQueryData(inboxKey, s.inbox);
      queryClient.setQueryData(unreadKey, s.unread);
    },
    [queryClient, inboxKey, unreadKey],
  );

  const settle = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: unreadKey });
  }, [queryClient, unreadKey]);

  const markRead = useMutation<void, Error, string, Snapshot>({
    mutationFn: (id) => broadcastsApi.markRead(userId, orgId, id),
    onMutate: async (id) => {
      const before = await snapshot();
      const wasUnread = before.inbox ? findMessage(before.inbox, id)?.read === false : false;
      queryClient.setQueryData<InboxData | undefined>(inboxKey, (d) => markReadInInbox(d, id));
      queryClient.setQueryData<number | undefined>(unreadKey, (n) => unreadAfterRead(n, wasUnread));
      return before;
    },
    // a message that is gone (404) needs no rollback: the next inbox read drops it
    onError: (_e, _id, ctx) => rollback(ctx),
    onSettled: settle,
  });

  const markAllRead = useMutation<number, Error, void, Snapshot>({
    mutationFn: () => broadcastsApi.markAllRead(userId, orgId),
    onMutate: async () => {
      const before = await snapshot();
      queryClient.setQueryData<InboxData | undefined>(inboxKey, (d) => markAllReadInInbox(d));
      queryClient.setQueryData<number | undefined>(unreadKey, (n) => (n === undefined ? n : 0));
      return before;
    },
    onError: (e, _v, ctx) => {
      rollback(ctx);
      toast.error(getErrorMessage(e, 'Could not mark the messages as read'));
    },
    onSettled: () => {
      settle();
      void queryClient.invalidateQueries({ queryKey: inboxKey });
    },
  });

  return { markRead, markAllRead };
}

/** Mark one message read / all read (optimistic). `mutate` never throws. */
export function useBroadcastReadActions() {
  const { markRead, markAllRead } = useReadMutations();
  const markOne = useCallback((id: string) => markRead.mutate(id), [markRead]);
  const markAll = useCallback(() => markAllRead.mutate(), [markAllRead]);
  return { markOne, markAll, markingAll: markAllRead.isPending };
}

export type BroadcastLookup =
  | { status: 'loading' }
  | { status: 'error'; error: unknown; retry: () => void }
  | { status: 'found'; message: BroadcastMessage }
  | { status: 'missing' };

/**
 * One message for the detail screen. The app API has no single-message read, so it comes from the inbox pages: a message
 * that is not in the loaded pages (deep link after a reload, a push tap) is looked up by loading the next pages, up to
 * `MAX_DETAIL_PAGES`. A message that is not there (deleted, not mine) is `missing`.
 */
export function useBroadcastMessage(id: string): BroadcastLookup {
  const q = useBroadcastInbox();
  const { data, isLoading, isError, error, hasNextPage, isFetchingNextPage, fetchNextPage, refetch, isFetching } = q;
  const message = useMemo(() => findMessage(data, id), [data, id]);
  const pages = data?.pages.length ?? 0;

  useEffect(() => {
    if (message || isError || isLoading || isFetching || isFetchingNextPage || !hasNextPage || pages >= MAX_DETAIL_PAGES) return;
    void fetchNextPage();
  }, [message, isError, isLoading, isFetching, isFetchingNextPage, hasNextPage, pages, fetchNextPage]);

  if (message) return { status: 'found', message };
  if (isError && !data) return { status: 'error', error, retry: () => void refetch() };
  if (isLoading || isFetching || isFetchingNextPage || (hasNextPage && pages < MAX_DETAIL_PAGES)) return { status: 'loading' };
  return { status: 'missing' };
}
