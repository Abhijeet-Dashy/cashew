import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { triggerHaptic } from '@/lib/haptics';
import { Pressable, View } from 'react-native';

import { Colors } from '@/constants/theme';
import type { NumpadKey } from '@/lib/numpad';

import { AppText } from './app-text';

const ROWS: NumpadKey[][] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['.', '0', 'back'],
];

type NumpadProps = { onKey: (key: NumpadKey) => void };

/** Custom numeric keypad: big targets, light haptic tick on every tap. */
export function Numpad({ onKey }: NumpadProps) {
  return (
    <View className="px-3">
      {ROWS.map((row) => (
        <View key={row.join('')} className="flex-row">
          {row.map((key) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={key === 'back' ? 'Delete' : key === '.' ? 'Decimal point' : key}
              onPress={() => {
                triggerHaptic('light');
                onKey(key);
              }}
              className="h-14 flex-1 items-center justify-center rounded-2xl active:bg-surface">
              {key === 'back' ? (
                <MaterialCommunityIcons name="backspace-outline" size={24} color={Colors.ink} />
              ) : (
                <AppText className="font-medium text-2xl">{key}</AppText>
              )}
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}
