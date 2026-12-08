import { View } from 'react-native';

import { AppText } from './app-text';
import { Button } from './button';

type EmptyStateProps = {
  /** Short emoji-free glyph shown in a soft badge. */
  glyph: string;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
};

/** Calm, human empty state — says what lives here and what to do next. */
export function EmptyState({ glyph, title, message, actionLabel, onAction }: EmptyStateProps) {
  return (
    <View className="items-center px-8 py-16">
      <View className="mb-6 h-16 w-16 items-center justify-center rounded-full border border-border bg-surface">
        <AppText variant="title" className="text-muted">
          {glyph}
        </AppText>
      </View>
      <AppText variant="title" className="mb-2 text-center">
        {title}
      </AppText>
      <AppText variant="caption" className="mb-8 text-center leading-5">
        {message}
      </AppText>
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} className="self-stretch" wrapperClassName="self-stretch" /> : null}
    </View>
  );
}
