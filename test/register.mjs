/**
 * Node module hooks so app source runs under `node --test` without a bundler:
 *  - `expo-sqlite` → the Node-backed shim
 *  - `@/…` path alias → src/…
 *  - extensionless relative imports → .ts
 */
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolvePath(dirname(fileURLToPath(import.meta.url)), '..');
const shimUrl = pathToFileURL(resolvePath(root, 'test/expo-sqlite-shim.mjs')).href;

function withTsExtension(basePath) {
  for (const candidate of [basePath, `${basePath}.ts`, `${basePath}.tsx`, resolvePath(basePath, 'index.ts')]) {
    if (existsSync(candidate) && /\.tsx?$/.test(candidate)) return candidate;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'expo-sqlite') return { url: shimUrl, shortCircuit: true };

    let basePath = null;
    if (specifier.startsWith('@/')) {
      basePath = resolvePath(root, 'src', specifier.slice(2));
    } else if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:') && !context.parentURL.includes('node_modules')) {
      basePath = resolvePath(dirname(fileURLToPath(context.parentURL)), specifier);
    }

    if (basePath) {
      const found = withTsExtension(basePath);
      if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
