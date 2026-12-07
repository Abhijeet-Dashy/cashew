import { View } from 'react-native';

import { Pastels } from '@/constants/theme';

import { AppText } from './ui/app-text';

const TINTS = Object.values(Pastels);

/** Initial in a soft pastel circle; the tint is stable per person id. */
export function PersonAvatar({ name, id, size = 44 }: { name: string; id: number; size?: number }) {
  const tint = TINTS[id % TINTS.length] ?? Pastels.mist;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2 }} className="items-center justify-center overflow-hidden">
      <View style={{ backgroundColor: tint, opacity: 0.18 }} className="absolute inset-0" />
      <AppText style={{ color: tint, fontSize: size * 0.4 }} className="font-semibold">
        {name.trim().charAt(0).toUpperCase() || '?'}
      </AppText>
    </View>
  );
}
