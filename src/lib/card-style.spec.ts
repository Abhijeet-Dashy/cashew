/**
 * Card colorways and finishes: every colour × finish must stay readable. These tests compute the
 * real WCAG contrast of what gets drawn (gradient stops, sheen overlay, translucent muted ink).
 */
import { describe, expect, test } from 'vitest';

import { CARD_FINISHES } from '@/db/schema';

import {
  CARD_SWATCHES,
  DEFAULT_CARD_FINISH,
  cardAccent,
  cardReference,
  getCardContrastTokens,
  getCardFace,
  resolveCardColor,
  resolveCardFinish,
} from './card-style';

const DARK = '#050505';
const LIGHT = '#F5F5F5';

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const lum = (c: RGB) => {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as RGB;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: RGB, b: RGB) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
/** `rgba(r,g,b,a)` or `#RRGGBB` painted over an opaque background. */
const over = (fg: string, bg: RGB): RGB => {
  const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(fg);
  if (!m) return rgb(fg);
  const a = Number(m[4]);
  return [0, 1, 2].map((i) => Math.round(Number(m[i + 1]) * a + bg[i]! * (1 - a))) as RGB;
};

const BRIGHT = ['Electric Lime', 'Soft Lavender', 'Warm Coral', 'Sky Cyan', 'Mint Emerald', 'Amber Gold', 'Rose Quartz', 'Platinum'];
const DEEP = ['Obsidian', 'Midnight'];

describe('card swatches', () => {
  test('8–10 unique swatches, including the six specified colorways', () => {
    expect(CARD_SWATCHES.length).toBeGreaterThanOrEqual(8);
    expect(CARD_SWATCHES.length).toBeLessThanOrEqual(10);
    expect(new Set(CARD_SWATCHES.map((s) => s.hex)).size).toBe(CARD_SWATCHES.length);
    expect(CARD_SWATCHES.slice(0, 6).map((s) => s.hex)).toEqual(['#D4F34A', '#C4B5FD', '#FF8A7A', '#7DD3FC', '#5EEAD4', '#1C1C22']);
    expect(CARD_SWATCHES.map((s) => s.name).sort()).toEqual([...BRIGHT, ...DEEP].sort());
  });
});

describe('getCardContrastTokens', () => {
  test('every bright swatch gets #050505 ink', () => {
    for (const s of CARD_SWATCHES.filter((x) => BRIGHT.includes(x.name))) {
      const t = getCardContrastTokens(s.hex);
      expect(t.ink, s.name).toBe(DARK);
      expect(t.pillBg, s.name).toBe(DARK);
      expect(t.pillInk, s.name).toBe(LIGHT);
      expect(ratio(rgb(t.ink), rgb(s.hex)), s.name).toBeGreaterThanOrEqual(7);
    }
  });

  test('every dark swatch gets #F5F5F5 ink', () => {
    for (const s of CARD_SWATCHES.filter((x) => DEEP.includes(x.name))) {
      const t = getCardContrastTokens(s.hex);
      expect(t.ink, s.name).toBe(LIGHT);
      expect(t.pillBg, s.name).toBe(LIGHT);
      expect(t.pillInk, s.name).toBe(DARK);
      expect(ratio(rgb(t.ink), rgb(s.hex)), s.name).toBeGreaterThanOrEqual(7);
    }
  });

  test('pure white and pure black never produce same-on-same', () => {
    expect(getCardContrastTokens('#FFFFFF').ink).toBe(DARK);
    expect(getCardContrastTokens('#000000').ink).toBe(LIGHT);
  });
});

describe('every swatch in every finish stays readable', () => {
  const cases = CARD_SWATCHES.flatMap((s) => CARD_FINISHES.map((finish) => ({ ...s, finish })));

  test.each(cases)('$name · $finish', ({ hex, finish }) => {
    const { stops, locations, sheen, tokens } = getCardFace(hex, finish);
    expect(stops.length).toBeGreaterThanOrEqual(2);
    expect(locations.length).toBe(stops.length);
    expect([...locations].sort((a, b) => a - b)).toEqual([...locations]);

    // what is actually behind the text: each gradient stop, with and without the sheen on top
    const backgrounds = stops.flatMap((stop) => [rgb(stop), over(sheen, rgb(stop))]);
    for (const bg of backgrounds) {
      expect(ratio(rgb(tokens.ink), bg), 'ink').toBeGreaterThanOrEqual(4.5);
      expect(ratio(over(tokens.inkMuted, bg), bg), 'muted ink').toBeGreaterThanOrEqual(4.5);
      expect(ratio(rgb(tokens.ink), over(tokens.pillSoft, bg)), 'ink on soft pill').toBeGreaterThanOrEqual(4.5);
      expect(ratio(over(tokens.fill, bg), over(tokens.track, bg)), 'progress fill on track').toBeGreaterThanOrEqual(3);
    }
    expect(ratio(rgb(tokens.pillInk), rgb(tokens.pillBg)), 'button').toBeGreaterThanOrEqual(7);
  });

  test('the four finishes look different from each other for the same colour', () => {
    for (const { hex } of CARD_SWATCHES) {
      const faces = CARD_FINISHES.map((f) => JSON.stringify(getCardFace(hex, f).stops));
      expect(new Set(faces).size, hex).toBe(CARD_FINISHES.length);
    }
  });
});

describe('resolving stored values', () => {
  test('a stored colour wins; nothing stored (or junk) falls back to an automatic one by id', () => {
    expect(resolveCardColor('stream', { id: 1, cardColor: '#1C1C22' })).toBe('#1C1C22');
    expect(resolveCardColor('stream', { id: 1, cardColor: null })).toBe('#D4F34A');
    expect(resolveCardColor('stream', { id: 2, cardColor: 'red' })).toBe('#C4B5FD');
    expect(resolveCardColor('account', { id: 1, cardColor: null })).toBe('#7DD3FC');
  });

  test('the first six cards of a stack are all different, and the cycle never goes out of range', () => {
    for (const kind of ['stream', 'account'] as const) {
      const first = [1, 2, 3, 4, 5, 6].map((id) => resolveCardColor(kind, { id, cardColor: null }));
      expect(new Set(first).size, kind).toBe(6);
      expect(resolveCardColor(kind, { id: 987, cardColor: null })).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  test('finish: known values pass through, anything else is the default', () => {
    expect(DEFAULT_CARD_FINISH).toBe('vibrant_matte');
    for (const f of CARD_FINISHES) expect(resolveCardFinish(f)).toBe(f);
    for (const bad of [null, undefined, '', 'glitter', 4]) expect(resolveCardFinish(bad)).toBe('vibrant_matte');
  });

  test('cardAccent stays visible on the black canvas, even for the dark swatches', () => {
    for (const { hex } of CARD_SWATCHES) expect(ratio(rgb(cardAccent(hex)), rgb(DARK)), hex).toBeGreaterThanOrEqual(4.5);
    expect(cardAccent('#D4F34A')).toBe('#D4F34A'); // bright colours are used as they are
  });

  test('reference code is the id, zero-padded to four digits', () => {
    expect(cardReference(3)).toBe('•••• 0003');
    expect(cardReference(12345)).toBe('•••• 2345');
  });
});
