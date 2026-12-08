import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/store/settings';


/**
 * Dark fades at the top (status bar) and bottom (above the tab bar) so scrolled content
 * dissolves into the AMOLED canvas instead of being cut off. Never blocks touches.
 * (A plain gradient is used on purpose: a blurred edge needs a masked blur, which isn't
 * reliably smooth on Android.)
 */
export function EdgeScrims({
  bottomHeight = 150,
  top = true,
  bottomOpacity = 1,
}: {
  bottomHeight?: number;
  /** Set false where a header already owns the top edge. */
  top?: boolean;
  /** How dark the bottom fade gets (0–1). Lower it to let content show through. */
  bottomOpacity?: number;
}) {
  const insets = useSafeAreaInsets();
  const { palette } = useTheme();
  const CLEAR = `${palette.canvas}00`; // the canvas colour at 0% alpha, so the fade never goes grey
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {top ? (
        <LinearGradient
          colors={[palette.canvas, palette.canvas, CLEAR]}
          locations={[0, 0.45, 1]}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 44 }}
        />
      ) : null}
      <LinearGradient
        colors={[CLEAR, bottomOpacity >= 1 ? palette.canvas : `${palette.canvas}${Math.round(bottomOpacity * 255).toString(16).padStart(2, '0')}`]}
        style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: bottomHeight }}
      />
    </View>
  );
}
