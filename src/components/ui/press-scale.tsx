import { Pressable, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { PRESS_SCALE, SPRING_SNAPPY } from '@/constants/motion';

type PressScaleProps = PressableProps & {
  /** Size while pressed. */
  scaleTo?: number;
  /** For how the element sits in its parent (stretching, absolute position), not how it looks. */
  wrapperClassName?: string;
  wrapperStyle?: StyleProp<ViewStyle>;
};

/** A Pressable that dips a little under the finger. Haptics stay with the caller. */
export function PressScale({ scaleTo = PRESS_SCALE.card, wrapperClassName, wrapperStyle, onPressIn, onPressOut, ...rest }: PressScaleProps) {
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  return (
    <View className={wrapperClassName} style={wrapperStyle}>
      <Animated.View style={style}>
        <Pressable
          {...rest}
          onPressIn={(e) => {
            scale.set(withSpring(scaleTo, SPRING_SNAPPY));
            onPressIn?.(e);
          }}
          onPressOut={(e) => {
            scale.set(withSpring(1, SPRING_SNAPPY));
            onPressOut?.(e);
          }}
        />
      </Animated.View>
    </View>
  );
}
