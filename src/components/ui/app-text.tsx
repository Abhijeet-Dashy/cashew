import { Text, type TextProps } from 'react-native';

import { Typography } from '@/constants/typography';
import { resolveTextClass } from '@/lib/text-color';

type Variant = 'hero' | 'title' | 'body' | 'caption' | 'label' | 'meta';

const variantClass: Record<Variant, string> = {
  // Oversized, bold hero numbers / headings
  hero: 'font-bold text-5xl text-ink',
  title: 'font-semibold text-xl text-ink',
  body: 'font-medium text-base text-ink',
  caption: 'font-regular text-caption text-muted',
  // Small, uppercase-tracked, understated
  label: 'font-semibold text-label uppercase text-muted',
  // Micro figures: dates, times, percentages, reference codes (IBM Plex Mono)
  meta: 'font-medium text-[11px] text-muted',
};

export type AppTextProps = TextProps & { variant?: Variant; className?: string };

/**
 * Themed text. The variant supplies a default colour, size and weight; any `text-<colour>`,
 * `text-<size>` or `font-<weight>` in `className` REPLACES that default (they are never both
 * applied — see `resolveTextClass`). On a light surface, pass `text-textOnInverse`.
 */
export function AppText({ variant = 'body', className = '', style, ...rest }: AppTextProps) {
  return <Text className={resolveTextClass(variantClass[variant], className)} style={variant === 'meta' ? [Typography.mono, style] : style} {...rest} />;
}
