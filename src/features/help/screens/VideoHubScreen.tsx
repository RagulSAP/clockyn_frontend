import React, { useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';

import { supportApi } from '@/api';
import { Screen } from '@/components/layout';
import { EmptyState, ErrorState, Reveal, SearchBar, SegmentedControl, SkeletonList, Text } from '@/components/ui';
import { getErrorMessage } from '@/lib/api/errors';
import { useSession } from '@/store/auth';
import { spacing } from '@/theme';
import type { SupportVideo } from '@/types/api/support';

import { AdminOnly } from '../components/AdminOnly';
import { VideoCard } from '../components/VideoCard';
import { VideoPlayerModal } from '../components/VideoPlayerModal';
import { VideoRow } from '../components/VideoRow';
import { useSupportVideos } from '../hooks/useSupportVideos';
import { useVideoHubPrefs } from '../hooks/useVideoHubPrefs';
import { SEARCH_FROM, cardColumns, chunk, filterVideos, formatTotalDuration, isNewVideo } from '../utils/videoHub';

/**
 * Video Hub: the active guide videos (the server only returns status = 1). Shown as cards (cover picture, length, "New" and "Watched"
 * tags) or as a list: the choice is remembered. A tap plays one full screen.
 */
export default function VideoHubScreen() {
  return (
    <AdminOnly>
      <VideoHub />
    </AdminOnly>
  );
}

function VideoHub() {
  const videos = useSupportVideos();
  const session = useSession();
  const { layout, setLayout, watched, markWatched } = useVideoHubPrefs(session?.userId);
  const [selected, setSelected] = useState<SupportVideo | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [gridWidth, setGridWidth] = useState(0);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await videos.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  const play = (video: SupportVideo) => {
    setSelected(video);
    markWatched(video.id);
    // Best effort: a failed tracking call must never get in the way of watching the video.
    if (session?.userId && session.orgId) {
      void supportApi.recordVideoView(video.id, { userId: session.userId, orgId: session.orgId }).catch(() => undefined);
    }
  };

  const list = useMemo(() => videos.data ?? [], [videos.data]);
  const shown = useMemo(() => filterVideos(list, query), [list, query]);
  const total = useMemo(() => formatTotalDuration(list), [list]);
  // fixed when the screen opens: whether a video is still "New" does not change while someone is looking at the list
  const [now] = useState(() => Date.now());
  const columns = cardColumns(gridWidth);
  const watchedSet = useMemo(() => new Set(watched), [watched]);
  const item = (v: SupportVideo) => ({ video: v, watched: watchedSet.has(v.id), isNew: isNewVideo(v.createdAt, now), onPress: play });

  return (
    <Screen title="Video Hub" subtitle="Step-by-step guides" refreshing={refreshing} onRefresh={onRefresh} testID="video-hub-screen">
      {videos.isLoading ? (
        <SkeletonList count={4} />
      ) : videos.isError ? (
        <ErrorState message={getErrorMessage(videos.error, 'Failed to load videos')} onRetry={() => void videos.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState icon="play" title="No videos yet" message="Guide videos will appear here as soon as they are added." />
      ) : (
        <Reveal>
          <View style={{ gap: spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
              <Text variant="callout" color="textSecondary" style={{ flexShrink: 1 }} testID="video-hub-summary">
                {list.length} {list.length === 1 ? 'video' : 'videos'}
                {total ? ` · ${total}` : ''}
              </Text>
              <SegmentedControl
                size="sm"
                value={layout}
                onChange={setLayout}
                options={[
                  { label: 'Cards', value: 'cards', icon: 'layout-grid' },
                  { label: 'List', value: 'list', icon: 'list' },
                ]}
                style={{ alignSelf: 'auto', width: 190 }}
                testID="video-hub-layout"
              />
            </View>

            {list.length >= SEARCH_FROM ? (
              <SearchBar value={query} onChangeText={setQuery} placeholder="Search videos" testID="video-hub-search" accessibilityLabel="Search videos" />
            ) : null}

            {shown.length === 0 ? (
              <EmptyState icon="search" title="No videos match" message="Try a different word." />
            ) : layout === 'cards' ? (
              <View onLayout={(e: LayoutChangeEvent) => setGridWidth(e.nativeEvent.layout.width)} style={{ gap: spacing.md }} testID="video-hub-cards">
                {chunk(shown, columns).map((row, r) => (
                  <View key={r} style={{ flexDirection: 'row', gap: spacing.md }}>
                    {row.map((v) => (
                      <View key={v.id} style={{ flex: 1 }}>
                        <VideoCard {...item(v)} />
                      </View>
                    ))}
                    {/* the last row keeps the same card width instead of stretching */}
                    {Array.from({ length: columns - row.length }, (_, i) => (
                      <View key={`pad-${i}`} style={{ flex: 1 }} />
                    ))}
                  </View>
                ))}
              </View>
            ) : (
              <View style={{ gap: spacing.sm }} testID="video-hub-list">
                {shown.map((v) => (
                  <VideoRow key={v.id} {...item(v)} />
                ))}
              </View>
            )}
          </View>
        </Reveal>
      )}
      <VideoPlayerModal video={selected} onClose={() => setSelected(null)} />
    </Screen>
  );
}
