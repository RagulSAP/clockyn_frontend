import React from 'react';
import { View } from 'react-native';

import { Card, Text } from '@/components/ui';
import { spacing } from '@/theme';
import type { SupportVideo } from '@/types/api/support';

import { spokenDuration } from '../utils/videoHub';
import { VideoThumb } from './VideoThumb';

export type VideoItemProps = {
  video: SupportVideo;
  watched: boolean;
  isNew: boolean;
  onPress: (video: SupportVideo) => void;
};

/** Screen-reader sentence: "Play Getting started, 2 minutes 5 seconds, new, watched". */
export function videoLabel(video: SupportVideo, watched: boolean, isNew: boolean): string {
  const spoken = spokenDuration(video.durationSeconds);
  return ['Play ' + video.name, spoken, isNew ? 'new' : '', watched ? 'watched' : ''].filter(Boolean).join(', ');
}

/** One video as a card: big cover picture, then the title and (when the operator wrote one) a short description. */
export function VideoCard({ video, watched, isNew, onPress }: VideoItemProps) {
  return (
    <Card padding={0} onPress={() => onPress(video)} accessibilityLabel={videoLabel(video, watched, isNew)} testID={`video-${video.id}`} style={{ flex: 1 }}>
      <View style={{ padding: spacing.sm }}>
        <VideoThumb video={video} watched={watched} isNew={isNew} />
        <View style={{ paddingHorizontal: spacing.xs, paddingTop: spacing.sm, paddingBottom: spacing.xs, gap: 2 }}>
          <Text variant="bodyStrong" numberOfLines={2}>
            {video.name}
          </Text>
          {video.description ? (
            <Text variant="caption" color="textSecondary" numberOfLines={2}>
              {video.description}
            </Text>
          ) : null}
        </View>
      </View>
    </Card>
  );
}
