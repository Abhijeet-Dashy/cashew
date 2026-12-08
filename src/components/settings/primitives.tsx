import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ReactNode } from 'react';
import { Pressable, Switch, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { IconBadge } from '@/components/ui/icon-badge';
import { Colors } from '@/constants/theme';
import { triggerHaptic } from '@/lib/haptics';
import { useTheme } from '@/store/settings';

type IconGlyph = keyof typeof MaterialCommunityIcons.glyphMap;

/** A muted eyebrow over a grouped card: the building block of every Settings section. */
export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="mb-7">
      <AppText variant="label" className="mb-2 px-1">
        {title}
      </AppText>
      <View className="overflow-hidden rounded-card border border-border bg-surface">{children}</View>
    </View>
  );
}

/** Hairline between two rows of a group. */
export const RowDivider = () => <View className="ml-16 h-px bg-border opacity-70" />;

type RowProps = {
  icon: IconGlyph;
  /** Badge tint. Defaults to muted. */
  tint?: string;
  label: string;
  /** Right-aligned current value, e.g. "1st of every month". */
  value?: string;
  /** Small count pill, e.g. "3 accounts". */
  pill?: string;
  /** Muted explanation under the label. */
  hint?: string;
  /** Coral-red label for destructive actions. */
  destructive?: boolean;
  disabled?: boolean;
  onPress: () => void;
  /** Hide the trailing chevron (for actions that don't navigate). */
  noChevron?: boolean;
};

export function SettingsRow({ icon, tint = Colors.muted, label, value, pill, hint, destructive, disabled, onPress, noChevron }: RowProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      disabled={disabled}
      onPress={() => {
        triggerHaptic('selection');
        onPress();
      }}
      className={`min-h-16 flex-row items-center gap-3 px-4 py-3 active:bg-elevated ${disabled ? 'opacity-40' : ''}`}>
      <IconBadge glyph={icon} color={destructive ? Colors.outflow : tint} size={40} />
      <View className="flex-1">
        <AppText className={`font-semibold ${destructive ? 'text-outflow' : ''}`}>{label}</AppText>
        {hint ? <AppText variant="caption">{hint}</AppText> : null}
      </View>
      {value ? (
        <AppText variant="caption" className="max-w-[45%] text-right font-medium text-ink" numberOfLines={1}>
          {value}
        </AppText>
      ) : null}
      {pill ? (
        <View className="rounded-full border border-border bg-elevated px-3 py-1">
          <AppText variant="caption" className="font-medium text-ink">
            {pill}
          </AppText>
        </View>
      ) : null}
      {noChevron ? null : <MaterialCommunityIcons name="chevron-right" size={16} color={Colors.muted} />}
    </Pressable>
  );
}

type ToggleProps = {
  icon: IconGlyph;
  label: string;
  hint?: string;
  value: boolean;
  onChange: (next: boolean) => void;
};

/** A switch row. On: accent track with a #050505 thumb (dark on the light fill); off: a quiet grey. */
export function SettingsToggle({ icon, label, hint, value, onChange }: ToggleProps) {
  const { palette, accent } = useTheme();
  return (
    <View className="min-h-16 flex-row items-center gap-3 px-4 py-3">
      <IconBadge glyph={icon} color={Colors.muted} size={40} />
      <View className="flex-1">
        <AppText className="font-semibold">{label}</AppText>
        {hint ? <AppText variant="caption">{hint}</AppText> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: palette.border, true: accent }}
        thumbColor={value ? Colors.textOnInverse : Colors.muted}
        ios_backgroundColor={palette.border}
      />
    </View>
  );
}
