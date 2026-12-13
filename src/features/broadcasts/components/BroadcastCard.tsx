import React from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';

import { Card, Text } from '@/components/ui';
import { formatDate } from '@/lib/datetime';
import { radii, spacing, useTheme } from '@/theme';
import type { BroadcastMessage } from '@/types/api/broadcasts';
import { NewDot } from './NewDot';

export type BroadcastCardProps = {
  message: BroadcastMessage;
  onPress: (message: BroadcastMessage) => void;
};

/** One message of the inbox: picture, title, 3 lines of the text, date and a NEW marker while it is unread. */
export function BroadcastCard({ message: m, onPress }: BroadcastCardProps) {
  const { colors } = useTheme();
  return (
    <Card
      padding={0}
      onPress={() => onPress(m)}
      testID={`broadcast-${m.id}`}
      accessibilityLabel={`${m.read ? '' : 'New. '}${m.title}`}
    >
      <View style={{ borderRadius: radii.lg - 1, overflow: 'hidden' }}>
        {m.imageUrl ? (
          <Image
            source={{ uri: m.imageUrl }}
            contentFit="cover"
            accessibilityLabel={m.title}
            style={{ width: '100%', height: 180, backgroundColor: colors.surfaceMuted }}
            testID={`broadcast-image-${m.id}`}
          />
        ) : null}
        <View style={{ padding: spacing.lg, gap: spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
            <Text variant="caption" color="textMuted" testID={`broadcast-date-${m.id}`}>
              {formatDate(m.sentAt)}
            </Text>
            {m.read ? null : <NewDot testID={`broadcast-new-${m.id}`} />}
          </View>
          <Text variant="title3" weight={m.read ? 'semibold' : 'bold'} numberOfLines={2}>
            {m.title}
          </Text>
          <Text variant="body" color="textSecondary" numberOfLines={3}>
            {m.body}
          </Text>
        </View>
      </View>
    </Card>
  );
}
