import React, { useCallback } from 'react';
import { View } from 'react-native';

import { Screen } from '@/components/layout';
import { Button, EmptyState, ErrorState, RefreshableList, SkeletonList, Spinner, Text } from '@/components/ui';
import { useRefreshOnFocus } from '@/hooks';
import { getErrorMessage } from '@/lib/api/errors';
import { useAppRouter } from '@/lib/navigation';
import { useRole } from '@/store/auth';
import { spacing } from '@/theme';
import type { BroadcastMessage } from '@/types/api/broadcasts';

import { BroadcastCard } from '../components/BroadcastCard';
import { useBroadcastInbox, useBroadcastReadActions, useBroadcastUnreadCount } from '../hooks/useBroadcasts';
import { updatesRoutesFor } from '../utils/updates';

/**
 * "Offers & Updates": the marketing messages the Clockyn team sent to this user (admin, manager and staff alike), newest
 * first. Pull to refresh, endless scrolling, a NEW marker on unread messages and "Mark all as read". Opening a message
 * shows it in full (and marks it read).
 */
export default function OffersUpdatesScreen() {
  const router = useAppRouter();
  const role = useRole();
  const inbox = useBroadcastInbox();
  const unread = useBroadcastUnreadCount();
  const { markAll, markingAll } = useBroadcastReadActions();
  const { detail } = updatesRoutesFor(role);

  useRefreshOnFocus(inbox.refetch);

  const open = useCallback((m: BroadcastMessage) => router.push(detail, { id: m.id }), [router, detail]);
  const onEnd = useCallback(() => {
    if (inbox.hasNextPage && !inbox.isFetchingNextPage) void inbox.fetchNextPage();
  }, [inbox]);

  // the badge number and the loaded list can differ (older pages not loaded yet): the button follows either
  const unreadCount = Math.max(unread.count, inbox.items.filter((m) => !m.read).length);

  let body: React.ReactNode;
  if (inbox.isLoading) {
    body = <SkeletonList count={4} variant="card" testID="broadcasts-loading" />;
  } else if (inbox.isError && inbox.items.length === 0) {
    body = <ErrorState message={getErrorMessage(inbox.error, 'Failed to load your messages')} onRetry={() => void inbox.refetch()} testID="broadcasts-error" />;
  } else {
    body = (
      <RefreshableList<BroadcastMessage>
        data={inbox.items}
        keyExtractor={(m) => m.id}
        refreshing={inbox.isRefetching && !inbox.isFetchingNextPage}
        onRefresh={() => void inbox.refetch()}
        onEndReached={onEnd}
        onEndReachedThreshold={0.6}
        ListHeaderComponent={
          unreadCount > 0 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingBottom: spacing.md }}>
              <Text variant="callout" color="textSecondary" testID="broadcasts-unread-label">
                {`${unreadCount} unread`}
              </Text>
              <Button
                title="Mark all as read"
                variant="ghost"
                size="sm"
                icon="check-check"
                loading={markingAll}
                onPress={markAll}
                testID="broadcasts-mark-all"
              />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <EmptyState
            icon="megaphone"
            title="No offers or updates yet"
            message="Offers and news from Clockyn will show up here."
            testID="broadcasts-empty"
          />
        }
        ListFooterComponent={
          <View style={{ paddingVertical: spacing.xl }}>{inbox.isFetchingNextPage ? <Spinner testID="broadcasts-more" /> : null}</View>
        }
        ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
        renderItem={({ item }) => <BroadcastCard message={item} onPress={open} />}
        showsVerticalScrollIndicator={false}
        testID="broadcasts-list"
      />
    );
  }

  return (
    <Screen
      title="Offers & Updates"
      scroll={false}
      maxWidth={760}
      refreshing={inbox.isRefetching}
      onRefresh={() => void inbox.refetch()}
      testID="offers-updates-screen"
    >
      {body}
    </Screen>
  );
}
