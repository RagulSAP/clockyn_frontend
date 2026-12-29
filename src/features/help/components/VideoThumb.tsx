import React, { useMemo, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';

import { Icon, Text, stableImageKey } from '@/components/ui';
import { radii, spacing, useTheme } from '@/theme';
import type { SupportVideo } from '@/types/api/support';

import { formatDuration } from '../utils/videoHub';

/** The picture sits on top of a video, so these stay dark / white in both themes (like the player). */
const PILL_BG = 'rgba(8, 10, 14, 0.74)';
const PILL_FG = '#FFFFFF';
const PLAY_BG = 'rgba(255, 255, 255, 0.92)';
const PLAY_FG = '#0B0B0D';
const SHADE = 'rgba(8, 10, 14, 0.14)';

/** Guide videos are phone recordings, so a portrait picture shows far more of the screen than a wide one would. */
export const THUMB_ASPECT = 4 / 5;

export type VideoThumbProps = {
  video: SupportVideo;
  /** The person has opened this video before. */
  watched?: boolean;
  /** Added recently. */
  isNew?: boolean;
  /** Small version for list rows: a smaller play button and no "New" word. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * Cover picture of a guide video: the thumbnail (or a quiet placeholder when there is none or it fails to load), a play button, the
 * duration pill bottom right, a "New" tag top left and a tick top right once the video has been opened.
 */
export function VideoThumb({ video, watched, isNew, compact, style }: VideoThumbProps) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);
  const url = video.thumbnailUrl;
  const source = useMemo(() => (url ? { uri: url, cacheKey: stableImageKey(url) } : null), [url]);
  const showImage = !!source && !failed;
  const duration = formatDuration(video.durationSeconds);
  const playSize = compact ? 26 : 44;

  return (
    <View
      style={[{ aspectRatio: THUMB_ASPECT, borderRadius: compact ? radii.sm : radii.md, overflow: 'hidden', backgroundColor: colors.primarySoft }, style]}
      testID={`video-thumb-${video.id}`}
    >
      {showImage ? (
        <Image
          source={source}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={180}
          recyclingKey={source.cacheKey}
          onError={() => setFailed(true)}
          accessibilityIgnoresInvertColors
        />
      ) : null}
      {showImage ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: SHADE }} /> : null}

      <View pointerEvents="none" style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <View
          style={{
            width: playSize,
            height: playSize,
            borderRadius: playSize / 2,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: showImage ? PLAY_BG : colors.surface,
            paddingLeft: compact ? 1 : 2,
          }}
        >
          <Icon name="play" size={compact ? 12 : 20} color={showImage ? PLAY_FG : colors.text} />
        </View>
      </View>

      {duration && !compact ? (
        <View
          pointerEvents="none"
          testID={`video-duration-${video.id}`}
          style={{
            position: 'absolute',
            right: compact ? 4 : spacing.sm,
            bottom: compact ? 4 : spacing.sm,
            paddingHorizontal: compact ? 5 : 7,
            paddingVertical: 2,
            borderRadius: radii.pill,
            backgroundColor: PILL_BG,
          }}
        >
          <Text variant="caption" weight="semibold" color={PILL_FG} style={{ fontSize: compact ? 10.5 : 12, lineHeight: compact ? 14 : 16 }}>
            {duration}
          </Text>
        </View>
      ) : null}

      {isNew && !compact ? (
        <View
          pointerEvents="none"
          testID={`video-new-${video.id}`}
          style={{ position: 'absolute', left: spacing.sm, top: spacing.sm, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radii.pill, backgroundColor: colors.primary }}
        >
          <Text variant="micro" color="onPrimary">
            NEW
          </Text>
        </View>
      ) : null}

      {watched ? (
        <View
          pointerEvents="none"
          testID={`video-watched-${video.id}`}
          style={{
            position: 'absolute',
            right: compact ? 4 : spacing.sm,
            top: compact ? 4 : spacing.sm,
            width: compact ? 16 : 22,
            height: compact ? 16 : 22,
            borderRadius: 11,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.success,
          }}
        >
          <Icon name="check" size={compact ? 10 : 14} color="#FFFFFF" />
        </View>
      ) : null}
    </View>
  );
}
