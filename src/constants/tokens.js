/**
 * Design tokens — the single source of truth for the Fold-inspired AMOLED theme.
 * Plain CommonJS so both `tailwind.config.js` (Node) and `theme.ts` (app code) can read it.
 */

const colors = {
  // Surfaces
  canvas: '#050505', // true AMOLED black
  surface: '#111111', // cards
  elevated: '#161616', // sheets, raised cards
  border: '#222222', // whisper-thin 1px borders

  // Text
  ink: '#F5F5F5', // numbers & titles
  muted: '#8A8A8E', // metadata & timestamps

  // Inverse pair — light/white controls (primary buttons, selected pills, the + button).
  // ALWAYS use these two together: whatever sits on `surfaceInverse` (label, icon) must be
  // `textOnInverse`, never `ink`, `canvas` or an inherited colour.
  surfaceInverse: '#F5F5F5',
  textOnInverse: '#050505',

  // Semantic signals — reserved strictly for financial meaning
  inflow: '#10B981', // inflows / owed to you
  outflow: '#EF4444', // outflows / you owe
  alert: '#F59E0B', // burn-rate alerts
};

/** Desaturated pastel tints for category chips and icon badges. */
const pastels = {
  sage: '#9DB8A3',
  lavender: '#B3A7D6',
  sand: '#D6C2A0',
  dustyBlue: '#8DA8C7',
  rose: '#D4A5AE',
  clay: '#C9A28F',
  mist: '#9FB9BC',
};

const radii = {
  card: 20,
  sheet: 24,
  pill: 999,
};

/**
 * Weights are separate font families on native, so each weight is its own token.
 * UI text is Plus Jakarta Sans; figures are Fraunces; metadata is IBM Plex Mono
 * (see `typography.ts` for how the last three are applied).
 */
const fonts = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  figure: 'Fraunces_600SemiBold',
  figureBold: 'Fraunces_700Bold',
  mono: 'IBMPlexMono_500Medium',
};

module.exports = { colors, pastels, radii, fonts };
