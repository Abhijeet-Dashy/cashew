/**
 * Typed view of the design tokens for places className can't reach
 * (native tab bar, charts, ActivityIndicator, status bar, etc.).
 * Values come from tokens.js so Tailwind and TS never disagree.
 */
import tokens from './tokens';

export const Colors = tokens.colors;
export const Pastels = tokens.pastels;
export const Radii = tokens.radii;
export const Fonts = tokens.fonts;

/** Ordered pastel palette for assigning category colors. */
export const CategoryColors = [
  Pastels.sage,
  Pastels.lavender,
  Pastels.sand,
  Pastels.dustyBlue,
  Pastels.rose,
  Pastels.clay,
  Pastels.mist,
] as const;
