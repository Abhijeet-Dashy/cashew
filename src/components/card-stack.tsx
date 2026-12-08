import { useEffect, type ReactNode } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';

import { PressScale } from '@/components/ui/press-scale';
import { SPRING_STACK } from '@/constants/motion';

type StackCardProps = {
  index: number;
  count: number;
  cardHeight: number;
  peek: number;
  gap: number;
  /** True when the FIRST card is the one in front while collapsed (the others peek out above it). */
  frontFirst: boolean;
  progress: SharedValue<number>;
  children: ReactNode;
};

/** One card of the stack: slides from its overlapped (peeking) slot to its place in the list. */
function StackCard({ index, count, cardHeight, peek, gap, frontFirst, progress, children }: StackCardProps) {
  // `depth` 0 = the front card. The expanded list always keeps the natural order (first on top).
  const depth = frontFirst ? index : count - 1 - index;
  const style = useAnimatedStyle(() => {
    const p = progress.get();
    const collapsedY = (count - 1 - depth) * peek;
    const expandedY = index * (cardHeight + gap);
    const behind = depth; // cards further back sit slightly narrower, for depth
    return {
      transform: [{ translateY: collapsedY + (expandedY - collapsedY) * p }, { scaleX: 1 - behind * 0.035 * (1 - p) }],
    };
  });
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: 0, height: cardHeight, zIndex: count - depth }, style]}>
      {children}
    </Animated.View>
  );
}

type CardStackProps<T> = {
  items: readonly T[];
  keyOf: (item: T) => string | number;
  /** Fixed card height; the top `peek` pixels are what shows when cards are stacked. */
  cardHeight: number;
  /** How much of each card behind the front one stays visible while collapsed. */
  peek?: number;
  gap?: number;
  expanded: boolean;
  /** Tapping a card while the stack is collapsed opens it. */
  onExpand: () => void;
  /** Which card sits in front while collapsed: the first (default) or the last. */
  frontFirst?: boolean;
  /** Tapping a card while the stack is open. */
  onPressItem?: (item: T) => void;
  /** Holding a card, stacked or open. */
  onLongPressItem?: (item: T) => void;
  renderCard: (item: T) => ReactNode;
};

/**
 * Wallet-style stack: collapsed, the cards overlap and each one's top edge peeks out; expanded,
 * they spread into a list. A single spring drives every card, so the motion stays in sync.
 */
export function CardStack<T>({
  items,
  keyOf,
  cardHeight,
  peek = 58,
  gap = 12,
  frontFirst = true,
  expanded,
  onExpand,
  onPressItem,
  onLongPressItem,
  renderCard,
}: CardStackProps<T>) {
  const progress = useSharedValue(expanded ? 1 : 0);
  useEffect(() => {
    progress.set(withSpring(expanded ? 1 : 0, SPRING_STACK));
  }, [expanded, progress]);

  const n = items.length;
  const collapsedH = cardHeight + Math.max(0, n - 1) * peek;
  const expandedH = n * cardHeight + Math.max(0, n - 1) * gap;
  const containerStyle = useAnimatedStyle(() => ({
    height: collapsedH + (expandedH - collapsedH) * progress.get(),
  }));

  if (n === 0) return null;

  return (
    <Animated.View style={containerStyle}>
      {items.map((item, i) => (
        <StackCard key={keyOf(item)} index={i} count={n} cardHeight={cardHeight} peek={peek} gap={gap} frontFirst={frontFirst} progress={progress}>
          <PressScale
            accessibilityRole="button"
            accessibilityHint={onLongPressItem ? 'Long press to customize this card' : undefined}
            onPress={() => (expanded || n === 1 ? onPressItem?.(item) : onExpand())}
            onLongPress={onLongPressItem ? () => onLongPressItem(item) : undefined}
            delayLongPress={350}
            style={{ height: cardHeight }}
            className="active:opacity-90">
            {renderCard(item)}
          </PressScale>
        </StackCard>
      ))}
    </Animated.View>
  );
}
