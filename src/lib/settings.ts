/**
 * App preferences: types, defaults, validation and the pure helpers built on them (theme tokens,
 * default account, stack order). No React, no database — so every rule is unit-testable.
 */
import { STACK_FRONT_ORDERS, SURFACE_THEMES, type StackFrontOrder, type SurfaceTheme } from '@/db/schema';

import { FinanceError } from './accounting';

export type AppSettings = {
  displayName: string;
  /** 1–28. */
  cycleResetDay: number;
  surfaceTheme: SurfaceTheme;
  /** Hex of the primary-action colour (buttons, selected pills). */
  accentColor: string;
  hapticsEnabled: boolean;
  showImpactToast: boolean;
  /** `first`: the first (primary) card sits in front of the Home stack; `last`: the latest one does. */
  stackFrontOrder: StackFrontOrder;
  /** `'last_used'`, or a pinned account id as text. */
  defaultAccountMode: string;
  /** Show •••• instead of the total Accounts balance on Home. */
  hideAccountTotal: boolean;
};

export const DEFAULT_SETTINGS: Readonly<AppSettings> = {
  displayName: 'Abhijeet',
  cycleResetDay: 1,
  surfaceTheme: 'amoled',
  accentColor: '#F5F5F5',
  hapticsEnabled: true,
  showImpactToast: true,
  stackFrontOrder: 'first',
  defaultAccountMode: 'last_used',
  hideAccountTotal: false,
};

export const DISPLAY_NAME_MAX = 30;
export const LAST_USED = 'last_used';

// ---------------------------------------------------------------------------------------
// Surfaces & accent
// ---------------------------------------------------------------------------------------

export type SurfacePalette = { label: string; canvas: string; surface: string; elevated: string; border: string };

/** Surface colours per theme. `amoled` matches the static tokens in `tokens.js`. */
export const SURFACE_PALETTES: Record<SurfaceTheme, SurfacePalette> = {
  amoled: { label: 'AMOLED Black', canvas: '#050505', surface: '#111111', elevated: '#161616', border: '#222222' },
  charcoal: { label: 'Soft Charcoal', canvas: '#0D0D0F', surface: '#18181B', elevated: '#1E1E22', border: '#2A2A2E' },
};

/** Muted accents that stay soft on black. Whatever sits on them must use `#050505` (textOnInverse). */
export const ACCENT_SWATCHES: readonly { name: string; hex: string }[] = [
  { name: 'Monochrome White', hex: '#F5F5F5' },
  { name: 'Soft Sage', hex: '#9DB8A3' },
  { name: 'Dusty Blue', hex: '#8DA8C7' },
  { name: 'Soft Lavender', hex: '#B3A7D6' },
  { name: 'Warm Peach', hex: '#E8B49A' },
  { name: 'Warm Sand', hex: '#D6C2A0' },
  { name: 'Dusty Rose', hex: '#D4A5AE' },
  { name: 'Mist', hex: '#9FB9BC' },
];

/** Fill of the active tab in the floating dock: Soft Lavender until another accent is chosen. */
export const dockTint = (accent: string) =>
  accent.toUpperCase() === DEFAULT_SETTINGS.accentColor ? '#C4B5FD' : accent;

const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

/** "#9DB8A3" → "157 184 163": the channel triplet NativeWind's `rgb(var(--x) / <alpha>)` expects. */
export function hexToChannels(hex: string): string {
  if (!isHexColor(hex)) throw new FinanceError('That isn’t a valid colour.');
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
}

/** CSS variables (name → "r g b") that restyle every themed class: canvas, cards, borders, accent. */
export function themeVars(s: Pick<AppSettings, 'surfaceTheme' | 'accentColor'>): Record<string, string> {
  const p = SURFACE_PALETTES[s.surfaceTheme] ?? SURFACE_PALETTES.amoled;
  return {
    '--c-canvas': hexToChannels(p.canvas),
    '--c-surface': hexToChannels(p.surface),
    '--c-elevated': hexToChannels(p.elevated),
    '--c-border': hexToChannels(p.border),
    '--c-inverse': hexToChannels(isHexColor(s.accentColor) ? s.accentColor : DEFAULT_SETTINGS.accentColor),
  };
}

// ---------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------

const isDefaultAccountMode = (v: unknown): v is string => v === LAST_USED || (typeof v === 'string' && /^[1-9][0-9]*$/.test(v));

/**
 * Strict check for a user edit. Returns the cleaned patch (e.g. a trimmed name) or throws a
 * FinanceError the UI can show as-is. Nothing is written when it throws.
 */
export function validateSettingsPatch(patch: Partial<AppSettings>): Partial<AppSettings> {
  const out: Partial<AppSettings> = {};
  if (patch.displayName !== undefined) {
    const name = typeof patch.displayName === 'string' ? patch.displayName.trim() : '';
    if (!name) throw new FinanceError('Enter a name.');
    if (name.length > DISPLAY_NAME_MAX) throw new FinanceError(`Keep the name under ${DISPLAY_NAME_MAX + 1} characters.`);
    out.displayName = name;
  }
  if (patch.cycleResetDay !== undefined) {
    const d = patch.cycleResetDay;
    if (typeof d !== 'number' || !Number.isInteger(d) || d < 1 || d > 28) {
      throw new FinanceError('The reset day must be a whole number from 1 to 28.');
    }
    out.cycleResetDay = d;
  }
  if (patch.surfaceTheme !== undefined) {
    if (!(SURFACE_THEMES as readonly string[]).includes(patch.surfaceTheme)) throw new FinanceError('Unknown surface style.');
    out.surfaceTheme = patch.surfaceTheme;
  }
  if (patch.accentColor !== undefined) {
    if (!isHexColor(patch.accentColor)) throw new FinanceError('That isn’t a valid accent colour.');
    out.accentColor = patch.accentColor.toUpperCase();
  }
  for (const key of ['hapticsEnabled', 'showImpactToast', 'hideAccountTotal'] as const) {
    if (patch[key] !== undefined) {
      if (typeof patch[key] !== 'boolean') throw new FinanceError('That setting must be on or off.');
      out[key] = patch[key];
    }
  }
  if (patch.stackFrontOrder !== undefined) {
    if (!(STACK_FRONT_ORDERS as readonly string[]).includes(patch.stackFrontOrder)) throw new FinanceError('Unknown card order.');
    out.stackFrontOrder = patch.stackFrontOrder;
  }
  if (patch.defaultAccountMode !== undefined) {
    if (!isDefaultAccountMode(patch.defaultAccountMode)) throw new FinanceError('Pick “Last used” or one of your accounts.');
    out.defaultAccountMode = patch.defaultAccountMode;
  }
  return out;
}

/**
 * Lenient read of unknown data (a stored row, an old or hand-edited backup): every field that is
 * missing or invalid falls back to its default, so loading settings can never fail.
 */
export function sanitizeSettings(raw: unknown): AppSettings {
  const src = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const out: AppSettings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
    if (src[key] === undefined || src[key] === null) continue;
    try {
      Object.assign(out, validateSettingsPatch({ [key]: src[key] } as Partial<AppSettings>));
    } catch {
      /* keep the default for this one field */
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Behaviour helpers
// ---------------------------------------------------------------------------------------

/**
 * Cards in a horizontal row (Accounts): `first` keeps the natural order with the primary card
 * leading; `last` flips it so the latest one leads.
 */
export function rowOrder<T>(items: readonly T[], order: StackFrontOrder): T[] {
  return order === 'last' ? [...items].reverse() : [...items];
}

/** Which index of a wallet stack sits in front (fully visible): the first or the last. */
export const frontIndex = (count: number, order: StackFrontOrder) => (count === 0 ? -1 : order === 'first' ? 0 : count - 1);

/** 1 → "1st", 22 → "22nd", 11 → "11th". */
export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}
