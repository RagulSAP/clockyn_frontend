import React, { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';

import { Screen } from '@/components/layout';
import { Button, Card, EmptyState, ErrorState, ImageViewer, Skeleton, Text, useToast } from '@/components/ui';
import { getErrorMessage } from '@/lib/api/errors';
import { formatDateTime } from '@/lib/datetime';
import { useAppRouter } from '@/lib/navigation';
import { useRole } from '@/store/auth';
import { radii, spacing, useTheme } from '@/theme';
import type { BroadcastMessage } from '@/types/api/broadcasts';

import { useBroadcastMessage, useBroadcastReadActions } from '../hooks/useBroadcasts';
import { isOpenableLink, linkButtonLabel, updatesRoutesFor } from '../utils/updates';

const DEFAULT_RATIO = 16 / 9;
const MAX_PICTURE_HEIGHT = 360;
const clampRatio = (r: number): number => (Number.isFinite(r) && r > 0 ? Math.min(2.4, Math.max(0.6, r)) : DEFAULT_RATIO);

/**
 * One message in full: picture (tap to enlarge), date, "Edited" hint, title, text and, when the sender added a link, an
 * "Open link" button. A link is only ever opened by tapping that button. Opening the message marks it read.
 */
export default function UpdateDetailScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = (Array.isArray(params.id) ? params.id[0] : params.id) ?? '';
  const router = useAppRouter();
  const role = useRole();
  const { list } = updatesRoutesFor(role);
  const lookup = useBroadcastMessage(id);
  const { markOne } = useBroadcastReadActions();
  const marked = useRef('');

  const message = lookup.status === 'found' ? lookup.message : null;
  useEffect(() => {
    if (!message || message.read || marked.current === message.id) return;
    marked.current = message.id; // once per opening; an edit that makes it unread again is read on the next opening
    markOne(message.id);
  }, [message, markOne]);

  let body: React.ReactNode;
  if (lookup.status === 'loading') {
    body = (
      <View style={{ gap: spacing.md }} testID="broadcast-detail-loading">
        <Skeleton height={200} />
        <Skeleton height={28} width="70%" />
        <Skeleton height={80} />
      </View>
    );
  } else if (lookup.status === 'error') {
    body = <ErrorState message={getErrorMessage(lookup.error, 'Failed to load this message')} onRetry={lookup.retry} testID="broadcast-detail-error" />;
  } else if (lookup.status === 'missing') {
    body = (
      <EmptyState
        icon="inbox"
        title="Message not available"
        message="This message was removed or is no longer in your inbox."
        action={{ label: 'Back to Offers & Updates', onPress: () => router.replace(list) }}
        testID="broadcast-detail-missing"
      />
    );
  } else {
    body = <MessageBody message={lookup.message} />;
  }

  return (
    <Screen title="Offers & Updates" maxWidth={760} testID="update-detail-screen" onBack={() => router.backOr(list)}>
      {body}
    </Screen>
  );
}

function MessageBody({ message: m }: { message: BroadcastMessage }) {
  const { colors } = useTheme();
  const toast = useToast();
  const [zoom, setZoom] = useState(false);
  const [ratio, setRatio] = useState(DEFAULT_RATIO);
  const link = isOpenableLink(m.linkUrl) ? m.linkUrl.trim() : null;

  const openLink = () => {
    if (!link) return;
    Linking.openURL(link).catch((e: unknown) => toast.error(getErrorMessage(e, 'Could not open the link')));
  };

  return (
    <Card padding={0} testID={`broadcast-detail-${m.id}`}>
      <View style={{ borderRadius: radii.lg - 1, overflow: 'hidden' }}>
        {m.imageUrl ? (
          <Pressable accessibilityRole="imagebutton" accessibilityLabel="Enlarge picture" onPress={() => setZoom(true)} testID="broadcast-detail-image">
            <Image
              source={{ uri: m.imageUrl }}
              contentFit="contain"
              accessibilityLabel={m.title}
              onLoad={(e) => setRatio(clampRatio(e.source.width / e.source.height))}
              // the whole picture is shown; a tall one is capped (letterboxed) so the text and the button stay near the top
              style={{ width: '100%', aspectRatio: ratio, maxHeight: MAX_PICTURE_HEIGHT, backgroundColor: colors.surfaceMuted }}
            />
          </Pressable>
        ) : null}
        <View style={{ padding: spacing.xl, gap: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm }}>
            <Text variant="caption" color="textMuted" testID="broadcast-detail-date">
              {formatDateTime(m.sentAt)}
            </Text>
            {m.edited ? (
              <Text variant="caption" color="textMuted" testID="broadcast-detail-edited">
                {'· Edited'}
              </Text>
            ) : null}
          </View>
          <Text variant="title2" accessibilityRole="header" testID="broadcast-detail-title">
            {m.title}
          </Text>
          <Text variant="body" color="textSecondary" selectable testID="broadcast-detail-body">
            {m.body}
          </Text>
          {link ? (
            <View style={{ paddingTop: spacing.sm }}>
              <Button
                title={linkButtonLabel(m)}
                icon="external-link"
                onPress={openLink}
                fullWidth
                testID="broadcast-detail-link"
                accessibilityHint="Opens the link in your browser"
              />
            </View>
          ) : null}
        </View>
      </View>
      <ImageViewer uri={m.imageUrl} visible={zoom} onClose={() => setZoom(false)} caption={m.title} testID="broadcast-image-viewer" />
    </Card>
  );
}
