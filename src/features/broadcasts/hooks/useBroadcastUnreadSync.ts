import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useAppActive } from '@/hooks';
import { queryKeys } from '@/lib/query/queryKeys';
import { useOrgId, useUserId } from '@/store/auth';
import { useBroadcastUnreadCount } from './useBroadcasts';

/**
 * Keeps the "Offers & Updates" unread count fresh for every role as soon as a session exists: it polls (see
 * `UNREAD_REFETCH_MS`), re-reads when the app returns to the foreground (native has no window-focus refetch; the web tab
 * does it through react-query) and, through `handlePushData`, when a broadcast push arrives while the app is open.
 * Mounted once by the app bootstrap. A failed load leaves the last known count in place.
 */
export function useBroadcastUnreadSync(): void {
  const userId = useUserId();
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const active = useAppActive();
  const wasActive = useRef(active);
  useBroadcastUnreadCount(); // observer: owns the polling interval

  useEffect(() => {
    const returned = !wasActive.current && active;
    wasActive.current = active;
    if (!returned || userId === '' || orgId === '') return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.broadcasts.unread(userId, orgId) }, { cancelRefetch: false });
  }, [active, userId, orgId, queryClient]);
}
