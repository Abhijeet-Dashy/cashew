const { colors, pastels, radii, fonts } = require('./src/constants/tokens');

/**
 * The surface and accent colours are CSS variables ("r g b" channels) so Settings can restyle the
 * whole app live: the root view sets them (see `themeVars` in src/lib/settings.ts) and every
 * `bg-canvas`, `border-border`, `bg-surfaceInverse`… follows. The static values in tokens.js are
 * the AMOLED defaults, used by `global.css` until the saved theme loads.
 */
const themed = {
  canvas: '--c-canvas',
  surface: '--c-surface',
  elevated: '--c-elevated',
  border: '--c-border',
  surfaceInverse: '--c-inverse',
};
const themedColors = Object.fromEntries(Object.entries(themed).map(([name, v]) => [name, `rgb(var(${v}) / <alpha-value>)`]));

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: { ...colors, ...themedColors, pastel: pastels },
      borderRadius: {
        card: `${radii.card}px`,
        sheet: `${radii.sheet}px`,
      },
      fontFamily: {
        regular: [fonts.regular],
        medium: [fonts.medium],
        semibold: [fonts.semibold],
        bold: [fonts.bold],
      },
      fontSize: {
        label: ['12px', { lineHeight: '16px', letterSpacing: '0.8px' }],
        caption: ['13px', { lineHeight: '18px' }],
      },
    },
  },
  plugins: [],
};
