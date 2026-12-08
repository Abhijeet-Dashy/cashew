import { useRef, type ComponentRef, type ReactNode } from 'react';
import { Keyboard, ScrollView, TextInput, View, type ScrollViewProps } from 'react-native';

/** Breathing room kept under a focused field. */
const REVEAL_MARGIN = 24;

/**
 * The ScrollView for anything with inputs: taps on blank space dismiss the keyboard, taps on
 * buttons go straight through, and when the visible area shrinks the focused field stays in view.
 */
export function KeyboardSafeScroll({ children, onLayout, onScroll, ...rest }: ScrollViewProps & { children: ReactNode }) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const contentRef = useRef<ComponentRef<typeof View>>(null);
  const offset = useRef(0);

  const reveal = (viewport: number) => {
    const input = TextInput.State.currentlyFocusedInput();
    const content = contentRef.current;
    if (!input || !content || !Keyboard.isVisible()) return;
    input.measureLayout(
      content,
      (_x, y, _width, height) => {
        const bottom = y + height + REVEAL_MARGIN;
        if (bottom > offset.current + viewport) scrollRef.current?.scrollTo({ y: bottom - viewport, animated: true });
      },
      () => {}, // the focused field belongs to another screen
    );
  };

  return (
    <ScrollView
      ref={scrollRef}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={32}
      onScroll={(e) => {
        offset.current = e.nativeEvent.contentOffset.y;
        onScroll?.(e);
      }}
      onLayout={(e) => {
        reveal(e.nativeEvent.layout.height);
        onLayout?.(e);
      }}
      {...rest}>
      <View ref={contentRef} collapsable={false}>
        {children}
      </View>
    </ScrollView>
  );
}
