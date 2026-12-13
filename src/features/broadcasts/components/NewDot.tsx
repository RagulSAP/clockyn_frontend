import React from 'react';
import { View } from 'react-native';

import { Text } from '@/components/ui';
import { spacing, useTheme } from '@/theme';

/** The "NEW" marker of an unread message: a mint dot with the word next to it (colour is never the only cue). */
export function NewDot({ testID }: { testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} accessible accessibilityLabel="New" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent }} />
      <Text variant="micro" weight="bold" color="textSecondary">
        NEW
      </Text>
    </View>
  );
}
