import { describe, expect, test } from 'vitest';

import { formatINR } from '@/lib/money';
import { dockTint } from '@/lib/settings';

import { FontFamily, Typography, amountColor, fadeHex, splitAmount } from './typography';

describe('splitAmount: the paise are drawn lighter than the rupees', () => {
  test.each([
    [formatINR(1234562), '₹12,345', '.62'],
    [formatINR(1000000), '₹10,000', ''],
    [formatINR(-50, { sign: true }), '-₹0', '.50'],
    [formatINR(12500005), '₹1,25,000', '.05'],
    [formatINR(0), '₹0', ''],
  ])('%s', (text, whole, fraction) => {
    expect(splitAmount(text)).toEqual({ whole, fraction });
    expect(whole + fraction).toBe(text);
  });
});

describe('amount colour (needed to fade the paise in the same hue)', () => {
  test('a colour class wins, then the tone, then the variant default', () => {
    expect(amountColor('font-semibold text-muted', 'inflow', 'body')).toBe('#8A8A8E');
    expect(amountColor('font-semibold', 'inflow', 'body')).toBe('#10B981');
    expect(amountColor('', 'neutral', 'caption')).toBe('#8A8A8E');
    expect(amountColor('', 'neutral', 'hero')).toBe('#F5F5F5');
    expect(amountColor('text-textOnInverse/70', 'neutral', 'body')).toBe('#050505');
  });

  test('fading appends an alpha channel to the same colour', () => {
    expect(fadeHex('#F5F5F5')).toBe('#F5F5F599');
  });
});

describe('font tokens', () => {
  test('UI is Plus Jakarta Sans, figures are Fraunces, metadata is IBM Plex Mono', () => {
    for (const w of [FontFamily.regular, FontFamily.medium, FontFamily.semibold, FontFamily.bold]) {
      expect(w).toMatch(/^PlusJakartaSans_/);
    }
    expect(FontFamily.figure).toBe('Fraunces_600SemiBold');
    expect(FontFamily.figureBold).toBe('Fraunces_700Bold');
    expect(FontFamily.mono).toBe('IBMPlexMono_500Medium');
  });

  test('figures and metadata use tabular digits', () => {
    for (const s of [Typography.figure, Typography.figureBold, Typography.mono]) {
      expect(s.fontVariant).toContain('tabular-nums');
    }
  });
});

describe('floating dock tint', () => {
  test('soft lavender while the accent is the default; otherwise the accent chosen in Settings', () => {
    expect(dockTint('#F5F5F5')).toBe('#C4B5FD');
    expect(dockTint('#f5f5f5')).toBe('#C4B5FD');
    expect(dockTint('#9DB8A3')).toBe('#9DB8A3');
  });
});
