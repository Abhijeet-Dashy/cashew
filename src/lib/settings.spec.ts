import { describe, expect, test } from 'vitest';

import {
  ACCENT_SWATCHES,
  DEFAULT_SETTINGS,
  DISPLAY_NAME_MAX,
  SURFACE_PALETTES,
  frontIndex,
  hexToChannels,
  ordinal,
  rowOrder,
  sanitizeSettings,
  themeVars,
  validateSettingsPatch,
} from './settings';
import { FinanceError } from './accounting';
import { resolveDefaultAccountId } from './defaults';

describe('defaults', () => {
  test('are exactly the specified values', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      displayName: 'Abhijeet',
      cycleResetDay: 1,
      surfaceTheme: 'amoled',
      accentColor: '#F5F5F5',
      hapticsEnabled: true,
      showImpactToast: true,
      stackFrontOrder: 'first',
      defaultAccountMode: 'last_used',
      hideAccountTotal: false,
    });
  });

  test('sanitizing nothing, or junk, yields the defaults', () => {
    for (const junk of [undefined, null, 42, 'x', [], {}]) expect(sanitizeSettings(junk)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('validation', () => {
  test('cycleResetDay accepts only whole numbers 1–28', () => {
    for (const ok of [1, 2, 15, 27, 28]) expect(validateSettingsPatch({ cycleResetDay: ok })).toEqual({ cycleResetDay: ok });
    for (const bad of [0, 29, 31, -1, 1.5, Number.NaN, Infinity, '5' as unknown as number]) {
      expect(() => validateSettingsPatch({ cycleResetDay: bad }), String(bad)).toThrow(FinanceError);
    }
  });

  test('displayName is trimmed, required, and capped', () => {
    expect(validateSettingsPatch({ displayName: '  Asha  ' })).toEqual({ displayName: 'Asha' });
    expect(() => validateSettingsPatch({ displayName: '   ' })).toThrow(/name/i);
    expect(() => validateSettingsPatch({ displayName: '' })).toThrow(FinanceError);
    expect(validateSettingsPatch({ displayName: 'x'.repeat(DISPLAY_NAME_MAX) })).toBeTruthy();
    expect(() => validateSettingsPatch({ displayName: 'x'.repeat(DISPLAY_NAME_MAX + 1) })).toThrow(FinanceError);
  });

  test('theme, order, toggles, accent and default-account values are checked', () => {
    expect(validateSettingsPatch({ surfaceTheme: 'charcoal', stackFrontOrder: 'last', hapticsEnabled: false, showImpactToast: false })).toEqual({
      surfaceTheme: 'charcoal', stackFrontOrder: 'last', hapticsEnabled: false, showImpactToast: false,
    });
    expect(() => validateSettingsPatch({ surfaceTheme: 'neon' as never })).toThrow(FinanceError);
    expect(() => validateSettingsPatch({ stackFrontOrder: 'middle' as never })).toThrow(FinanceError);
    expect(() => validateSettingsPatch({ hapticsEnabled: 'yes' as never })).toThrow(FinanceError);
    expect(validateSettingsPatch({ accentColor: '#9db8a3' })).toEqual({ accentColor: '#9DB8A3' });
    for (const bad of ['red', '#FFF', '9DB8A3', '#GGGGGG']) expect(() => validateSettingsPatch({ accentColor: bad })).toThrow(FinanceError);
    expect(validateSettingsPatch({ defaultAccountMode: '3' })).toEqual({ defaultAccountMode: '3' });
    expect(validateSettingsPatch({ defaultAccountMode: 'last_used' })).toEqual({ defaultAccountMode: 'last_used' });
    for (const bad of ['', '0', '-2', 'abc', '3.5', '03']) expect(() => validateSettingsPatch({ defaultAccountMode: bad }), bad).toThrow(FinanceError);
  });

  test('a rejected patch returns nothing partial: the first bad field throws', () => {
    expect(() => validateSettingsPatch({ displayName: 'Ok', cycleResetDay: 99 })).toThrow(FinanceError);
  });

  test('sanitize keeps every valid field and defaults only the invalid ones', () => {
    const out = sanitizeSettings({
      displayName: ' Asha ', cycleResetDay: 99, surfaceTheme: 'charcoal', accentColor: 'nope',
      hapticsEnabled: false, showImpactToast: 'x', stackFrontOrder: 'last', defaultAccountMode: '7',
    });
    expect(out).toEqual({
      displayName: 'Asha', cycleResetDay: 1, surfaceTheme: 'charcoal', accentColor: '#F5F5F5',
      hapticsEnabled: false, showImpactToast: true, stackFrontOrder: 'last', defaultAccountMode: '7',
      hideAccountTotal: false,
    });
  });
});

describe('theme tokens', () => {
  test('hex → channels, exactly', () => {
    expect(hexToChannels('#050505')).toBe('5 5 5');
    expect(hexToChannels('#9DB8A3')).toBe('157 184 163');
    expect(() => hexToChannels('9DB8A3')).toThrow(FinanceError);
  });

  test('AMOLED = #050505 canvas / #111111 cards; Charcoal = #0D0D0F / #18181B', () => {
    expect(SURFACE_PALETTES.amoled).toMatchObject({ canvas: '#050505', surface: '#111111' });
    expect(SURFACE_PALETTES.charcoal).toMatchObject({ canvas: '#0D0D0F', surface: '#18181B' });
    const a = themeVars({ surfaceTheme: 'amoled', accentColor: '#F5F5F5' });
    expect(a).toEqual({ '--c-canvas': '5 5 5', '--c-surface': '17 17 17', '--c-elevated': '22 22 22', '--c-border': '34 34 34', '--c-inverse': '245 245 245' });
    const c = themeVars({ surfaceTheme: 'charcoal', accentColor: '#9DB8A3' });
    expect(c['--c-canvas']).toBe('13 13 15');
    expect(c['--c-surface']).toBe('24 24 27');
    expect(c['--c-inverse']).toBe('157 184 163');
  });

  test('a bad accent can never produce a broken theme', () => {
    expect(themeVars({ surfaceTheme: 'amoled', accentColor: 'garbage' })['--c-inverse']).toBe('245 245 245');
  });

  test('themed tailwind classes are wired to those variables', async () => {
    const { readFileSync } = await import('node:fs');
    const cfg = readFileSync(new URL('../../tailwind.config.js', import.meta.url), 'utf8');
    for (const v of ['--c-canvas', '--c-surface', '--c-elevated', '--c-border', '--c-inverse']) expect(cfg).toContain(v);
    const css = readFileSync(new URL('../global.css', import.meta.url), 'utf8');
    for (const v of Object.keys(themeVars({ surfaceTheme: 'amoled', accentColor: '#F5F5F5' }))) expect(css).toContain(v);
  });
});

describe('accent swatches (contrast rule: #050505 on every light fill)', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
    const f = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
  };

  test('6–8 unique swatches including the monochrome default', () => {
    expect(ACCENT_SWATCHES.length).toBeGreaterThanOrEqual(6);
    expect(ACCENT_SWATCHES.length).toBeLessThanOrEqual(8);
    expect(new Set(ACCENT_SWATCHES.map((s) => s.hex)).size).toBe(ACCENT_SWATCHES.length);
    expect(ACCENT_SWATCHES[0]).toEqual({ name: 'Monochrome White', hex: DEFAULT_SETTINGS.accentColor });
    for (const name of ['Soft Sage', 'Dusty Blue', 'Soft Lavender', 'Warm Peach', 'Warm Sand']) expect(ACCENT_SWATCHES.map((s) => s.name)).toContain(name);
  });

  test('dark text on every accent is comfortably readable (≥ 7:1), and white text would not be', () => {
    for (const { name, hex } of ACCENT_SWATCHES) {
      expect(contrast('#050505', hex), `${name} with #050505`).toBeGreaterThanOrEqual(7);
      expect(contrast('#F5F5F5', hex), `${name} with white`).toBeLessThan(4.5);
    }
  });

  test('every accent survives the validator unchanged (case aside)', () => {
    for (const { hex } of ACCENT_SWATCHES) expect(validateSettingsPatch({ accentColor: hex }).accentColor).toBe(hex.toUpperCase());
  });
});

describe('default account resolution', () => {
  const accounts = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const txs = [
    { id: 10, type: 'expense', accountId: 2 },
    { id: 11, type: 'income', accountId: 3 },
    { id: 12, type: 'transfer', accountId: 1 }, // a transfer never makes an account "last used"
  ];

  test('"last used" follows the newest expense/income', () => {
    expect(resolveDefaultAccountId('last_used', txs, accounts)).toBe(3);
  });
  test('a pinned account wins over history', () => {
    expect(resolveDefaultAccountId('1', txs, accounts)).toBe(1);
  });
  test('a pinned account that no longer exists falls back to last used', () => {
    expect(resolveDefaultAccountId('9', txs, accounts)).toBe(3);
  });
  test('no history → the first account; no accounts → null', () => {
    expect(resolveDefaultAccountId('last_used', [], accounts)).toBe(1);
    expect(resolveDefaultAccountId('2', [], [])).toBeNull();
  });
});

describe('small helpers', () => {
  test('ordinals', () => {
    const got = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 28].map(ordinal);
    expect(got).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '28th']);
  });
  test('row order: primary first by default, latest first when flipped; input untouched', () => {
    const items = ['a', 'b', 'c'];
    expect(rowOrder(items, 'first')).toEqual(['a', 'b', 'c']);
    expect(rowOrder(items, 'last')).toEqual(['c', 'b', 'a']);
    expect(items).toEqual(['a', 'b', 'c']);
  });
  test('front card index', () => {
    expect(frontIndex(4, 'first')).toBe(0);
    expect(frontIndex(4, 'last')).toBe(3);
    expect(frontIndex(0, 'first')).toBe(-1);
  });
});
