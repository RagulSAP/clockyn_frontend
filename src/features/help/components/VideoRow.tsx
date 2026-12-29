import React from 'react';
import { View } from 'react-native';

import { Badge, Card, Icon, Text } from '@/components/ui';
import { spacing } from '@/theme';

import { formatDuration } from '../utils/videoHub';
import { VideoThumb } from './VideoThumb';
import { videoLabel, type VideoItemProps } from './VideoCard';

/** One video as a list row: a small cover picture, the title, one line of description, and the length with "New" / "Watched" tags. */
export function VideoRow({ video, watched, isNew, onPress }: VideoItemProps) {
  const duration = formatDuration(video.durationSeconds);
  return (
    <Card padding={spacing.sm} onPress={() => onPress(video)} accessibilityLabel={videoLabel(video, watched, isNew)} testID={`video-${video.id}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <VideoThumb video={video} watched={false} isNew={false} compact style={{ width: 64 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong" numberOfLines={2}>
            {video.name}
          </Text>
          {video.description ? (
            <Text variant="caption" color="textSecondary" numberOfLines={1}>
              {video.description}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 2, flexWrap: 'wrap' }}>
            {duration ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon name="clock" size={13} color="textMuted" />
                <Text variant="caption" color="textMuted">
                  {duration}
                </Text>
              </View>
            ) : null}
            {isNew ? <Badge label="New" tone="primary" size="sm" testID={`video-new-${video.id}`} /> : null}
            {watched ? <Badge label="Watched" tone="success" size="sm" icon="check" testID={`video-watched-${video.id}`} /> : null}
          </View>
        </View>
        <Icon name="chevron-right" size={18} color="textMuted" />
      </View>
    </Card>
  );
}
