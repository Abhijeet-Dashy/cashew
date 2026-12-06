import { ScrollView, View, type ScrollViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from './app-text';

type ScreenProps = ScrollViewProps & {
  title?: string;
  subtitle?: string;
};

/** AMOLED canvas with a large calm header and room for the floating tab bar. */
export function Screen({ title, subtitle, children, contentContainerStyle, ...rest }: ScreenProps) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentInsetAdjustmentBehavior="never"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[{ paddingTop: insets.top + 16, paddingBottom: 140, paddingHorizontal: 20 }, contentContainerStyle]}
      {...rest}>
      {title ? (
        <View className="mb-6">
          <AppText variant="title" className="text-3xl">
            {title}
          </AppText>
          {subtitle ? (
            <AppText variant="caption" className="mt-1">
              {subtitle}
            </AppText>
          ) : null}
        </View>
      ) : null}
      {children}
    </ScrollView>
  );
}
