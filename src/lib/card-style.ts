/**
 * Debit-card colorways and finishes for streams and accounts. Pure rules (no React Native), so
 * every colour × finish combination can be contrast-checked in tests.
 *
 * Cards are always painted opaque: in the wallet stack they overlap, so real transparency would let
 * the card behind bleed through the text. "Frosted Glass" is a milky tint with a bright rim instead.
 */
import { CARD_FINISHES, type CardFinish } from '@/db/schema';

import { contrastRatio, isHex, mixHex, rgba } from './color';

export const CARD_INK_DARK = '#050505';
export const CARD_INK_LIGHT = '#F5F5F5';

export const CARD_SWATCHES: readonly { name: string; hex: string }[] = [
  { name: 'Electric Lime', hex: '#D4F34A' },
  { name: 'Soft Lavender', hex: '#C4B5FD' },
  { name: 'Warm Coral', hex: '#FF8A7A' },
  { name: 'Sky Cyan', hex: '#7DD3FC' },
  { name: 'Mint Emerald', hex: '#5EEAD4' },
  { name: 'Obsidian', hex: '#1C1C22' },
  { name: 'Amber Gold', hex: '#F5C451' },
  { name: 'Rose Quartz', hex: '#F9A8D4' },
  { name: 'Platinum', hex: '#D9DCE3' },
  { name: 'Midnight', hex: '#1E2A4A' },
];

export const FINISH_LABELS: Record<CardFinish, string> = {
  vibrant_matte: 'Vibrant Matte',
  satin_gradient: 'Satin Gradient',
  obsidian_metallic: 'Obsidian Metallic',
  frosted_glass: 'Frosted Glass',
};

export const DEFAULT_CARD_FINISH: CardFinish = 'vibrant_matte';

export type CardKind = 'stream' | 'account';

/** Where each kind starts in the swatch list, so the first account and first stream differ. */
const AUTO_OFFSET: Record<CardKind, number> = { stream: 0, account: 3 };

/** The saved colour, or an automatic one that stays the same for this card (picked by its id). */
export function resolveCardColor(kind: CardKind, card: { id: number; cardColor: string | null }): string {
  if (isHex(card.cardColor)) return card.cardColor.toUpperCase();
  const i = (Math.max(1, card.id) - 1 + AUTO_OFFSET[kind]) % CARD_SWATCHES.length;
  return CARD_SWATCHES[i]!.hex;
}

export function resolveCardFinish(v: unknown): CardFinish {
  return (CARD_FINISHES as readonly unknown[]).includes(v) ? (v as CardFinish) : DEFAULT_CARD_FINISH;
}

export type CardContrastTokens = {
  /** Main text and icons. */
  ink: string;
  /** Metadata: translucent ink. */
  inkMuted: string;
  /** Progress bar track and fill. */
  track: string;
  fill: string;
  /** Solid button: `pillInk` on `pillBg`. */
  pillBg: string;
  pillInk: string;
  /** Quiet chip behind `ink` text (e.g. the target account). */
  pillSoft: string;
};

/** Dark ink on bright backgrounds, light ink on dark ones — whichever reads better. */
export function getCardContrastTokens(bgColor: string): CardContrastTokens {
  const darkInk = contrastRatio(bgColor, CARD_INK_DARK) >= contrastRatio(bgColor, CARD_INK_LIGHT);
  const ink = darkInk ? CARD_INK_DARK : CARD_INK_LIGHT;
  const other = darkInk ? CARD_INK_LIGHT : CARD_INK_DARK;
  return {
    ink,
    inkMuted: rgba(ink, darkInk ? 0.72 : 0.78),
    track: rgba(ink, 0.16),
    fill: ink,
    pillBg: ink,
    pillInk: other,
    // a light lift on dark cards and on bright ones alike keeps `ink` readable on top
    pillSoft: darkInk ? 'rgba(255, 255, 255, 0.34)' : 'rgba(255, 255, 255, 0.08)',
  };
}

export type CardFace = {
  /** Gradient stops, top-left → bottom-right. */
  stops: [string, string, ...string[]];
  locations: [number, number, ...number[]];
  /** Colour at the middle of the diagonal highlight laid over the gradient. */
  sheen: string;
  border: string;
  /** Specular top edge. */
  topEdge: string;
  tokens: CardContrastTokens;
};

const WHITE = '#FFFFFF';
const BLACK = '#000000';
const OBSIDIAN = '#101014';
const SPECULAR = 'rgba(255, 255, 255, 0.18)';

/** Everything needed to paint one card: gradient, highlight, edges and matching ink. */
export function getCardFace(color: string, finish: CardFinish): CardFace {
  const base = isHex(color) ? color.toUpperCase() : CARD_SWATCHES[0]!.hex;
  const dark = getCardContrastTokens(base).ink === CARD_INK_LIGHT;
  const lighten = (a: number) => mixHex(base, WHITE, a);
  const darken = (a: number) => mixHex(base, BLACK, a);

  switch (finish) {
    case 'satin_gradient':
      return {
        stops: [lighten(dark ? 0.14 : 0.34), base, darken(0.12)],
        locations: [0, 0.55, 1],
        sheen: `rgba(255, 255, 255, ${dark ? 0.07 : 0.22})`,
        border: 'rgba(255, 255, 255, 0.14)',
        topEdge: SPECULAR,
        tokens: getCardContrastTokens(base),
      };
    case 'obsidian_metallic': {
      // dark brushed metal that carries a tint of the chosen colour
      const metal = mixHex(base, OBSIDIAN, 0.8);
      return {
        stops: [mixHex(metal, WHITE, 0.1), metal, mixHex(metal, WHITE, 0.06), mixHex(metal, BLACK, 0.35)],
        locations: [0, 0.4, 0.62, 1],
        sheen: 'rgba(255, 255, 255, 0.06)',
        border: rgba(cardAccent(base), 0.45),
        topEdge: rgba(cardAccent(base), 0.7),
        tokens: getCardContrastTokens(metal),
      };
    }
    case 'frosted_glass': {
      const milk = lighten(dark ? 0.1 : 0.42);
      return {
        stops: [mixHex(milk, WHITE, dark ? 0.05 : 0.2), milk, mixHex(milk, base, 0.5)],
        locations: [0, 0.45, 1],
        sheen: `rgba(255, 255, 255, ${dark ? 0.08 : 0.3})`,
        border: 'rgba(255, 255, 255, 0.42)',
        topEdge: 'rgba(255, 255, 255, 0.6)',
        tokens: getCardContrastTokens(milk),
      };
    }
    case 'vibrant_matte':
      return {
        stops: [lighten(0.04), base, darken(0.05)],
        locations: [0, 0.5, 1],
        sheen: `rgba(255, 255, 255, ${dark ? 0.03 : 0.08})`,
        border: 'rgba(255, 255, 255, 0.1)',
        topEdge: SPECULAR,
        tokens: getCardContrastTokens(base),
      };
  }
}

/** The card's colour as used on the black canvas (dots, tints): dark swatches are lifted. */
export function cardAccent(color: string): string {
  return contrastRatio(color, CARD_INK_DARK) >= 4.5 ? color : mixHex(color, WHITE, 0.55);
}

/** Subtle card-style reference code from the row id. */
export const cardReference = (id: number) => `•••• ${String(id % 10000).padStart(4, '0')}`;
