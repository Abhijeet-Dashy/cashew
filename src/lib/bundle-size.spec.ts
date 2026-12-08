/** Guards the bundle: each of these would silently put hundreds of KB back into the app. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../', import.meta.url));

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.(spec|test)\.ts$/.test(name) ? [path] : [];
  });

const offenders = (pattern: RegExp) => sources(SRC).filter((file) => pattern.test(readFileSync(file, 'utf8')));

describe('bundle size guards', () => {
  it('never imports the @expo/vector-icons barrel: it ships all 19 icon fonts', () => {
    expect(offenders(/from\s+['"]@expo\/vector-icons['"]/)).toEqual([]);
  });

  it('uses one icon family, MaterialCommunityIcons', () => {
    const families = /@expo\/vector-icons\/(?!MaterialCommunityIcons|build\/vendor\/react-native-vector-icons\/glyphmaps\/MaterialCommunityIcons)/;
    expect(offenders(families)).toEqual([]);
    expect(offenders(/<Ionicons\b/)).toEqual([]);
  });

  it('imports Google Fonts one weight at a time, never a whole family', () => {
    expect(offenders(/from\s+['"]@expo-google-fonts\/[a-z-]+['"]/)).toEqual([]);
  });
});
