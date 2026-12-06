const { colors, pastels, radii, fonts } = require('./src/constants/tokens');

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: { ...colors, pastel: pastels },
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
