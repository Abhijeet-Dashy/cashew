/**
 * Typography tokens. Three families, three jobs:
 *  - Plus Jakarta Sans: UI and body text (applied through the `font-*` Tailwind classes);
 *  - Fraunces: balances and currency figures, for a vintage-passbook character;
 *  - IBM Plex Mono: dates, times, percentages and card reference codes.
 *
 * Fraunces and Plex Mono are applied through `style` (which beats the class-based UI font).
 * Fraunces has no "→" glyph, so keep arrows in UI text.
 */
import type { TextStyle } from 'react-native';

import tokens from './tokens';

export const FontFamily = tokens.fonts;

// `fontWeight: 'normal'`: each weight is its own font file, so Android must not fake-bold it.
const face = (fontFamily: string): TextStyle => ({
  fontFamily,
  fontWeight: 'normal',
  fontVariant: ['tabular-nums', 'lining-nums'],
});

export const Typography = {
  figure: face(FontFamily.figure),
  figureBold: face(FontFamily.figureBold),
  mono: face(FontFamily.mono),
} as const;

/** "₹12,345.62" → the rupees and the paise, so the paise can be drawn lighter. */
export function splitAmount(text: string): { whole: string; fraction: string } {
  const match = /^(.*?)(\.\d{1,2})$/.exec(text);
  return match ? { whole: match[1]!, fraction: match[2]! } : { whole: text, fraction: '' };
}

type Tone = 'neutral' | 'inflow' | 'outflow' | 'alert';

/** The hex an amount will render in: a `text-<colour>` class, else its tone, else the variant's default. */
export function amountColor(className: string, tone: Tone, variant: string): string {
  const named = /(?:^|\s)text-(ink|muted|inflow|outflow|alert|textOnInverse)(?:\/\d+)?(?=\s|$)/.exec(className)?.[1];
  const key = (named ?? (tone !== 'neutral' ? tone : variant === 'caption' || variant === 'label' ? 'muted' : 'ink')) as keyof typeof tokens.colors;
  return tokens.colors[key];
}

/** `#RRGGBB` at 60% opacity — nested text can't use `opacity`, so the colour carries it. */
export const fadeHex = (hex: string) => `${hex}99`;
