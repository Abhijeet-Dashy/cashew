import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * Vitest runs the `*.spec.ts` suites. The older `*.test.ts` suites use `node:test` and keep running
 * through `npm run test:node`. Both share the same real services over a Node-backed SQLite shim.
 */
export default defineConfig({
  resolve: {
    alias: [
      { find: /^expo-sqlite$/, replacement: here('./test/expo-sqlite-shim.mjs') },
      { find: /^@\/(.*)$/, replacement: `${here('./src')}/$1` },
    ],
  },
  test: {
    include: ['src/**/*.spec.ts'],
    environment: 'node',
    // drizzle's expo driver imports `expo-sqlite` itself; inline it so the alias above reaches it.
    server: { deps: { inline: [/drizzle-orm/] } },
  },
});
