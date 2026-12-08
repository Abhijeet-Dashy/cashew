/**
 * Regression guard for the "white text on a white button" bug:
 *  1. the colour resolver never sends two text colours to one element,
 *  2. the token pairs have real contrast (WCAG),
 *  3. a source audit fails if a light surface is built with the wrong text/icon colour.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import tokens from '../constants/tokens.js';
import { TEXT_COLOR_TOKENS, hasFontSize, hasFontWeight, hasTextColor, resolveTextClass } from './text-color.ts';

describe('text colour resolution', () => {
  const body = 'font-medium text-base text-ink';
  const caption = 'font-regular text-caption text-muted';

  test('the bug: a colour passed in REPLACES the variant default (never both)', () => {
    assert.equal(resolveTextClass(body, 'font-semibold text-textOnInverse'), 'text-base font-semibold text-textOnInverse'); // semibold replaces the default medium
    assert.equal(resolveTextClass(body, 'text-canvas'), 'font-medium text-base text-canvas');
    assert.equal(resolveTextClass(caption, 'text-ink'), 'font-regular text-caption text-ink'); // caption's muted is dropped
  });

  test('opacity variants and every token count as a colour', () => {
    assert.ok(hasTextColor('text-textOnInverse/70'));
    assert.ok(hasTextColor('font-bold text-border'));
    assert.ok(hasTextColor('text-pastel-sage'));
    assert.ok(hasTextColor('text-[#050505]'));
    for (const t of TEXT_COLOR_TOKENS) assert.ok(hasTextColor(`text-${t}`), t);
  });

  test('sizes are not colours, so the default colour stays', () => {
    for (const c of ['text-xs', 'text-sm', 'text-base', 'text-2xl', 'text-5xl', 'text-caption', 'text-label', 'text-center', 'text-[11px]']) {
      assert.equal(hasTextColor(c), false, c);
    }
    assert.equal(resolveTextClass(body, 'text-center'), 'font-medium text-base text-ink text-center'); // alignment is none of the three
    assert.equal(resolveTextClass(body, 'uppercase mb-2'), 'font-medium text-base text-ink uppercase mb-2');
    assert.equal(resolveTextClass(body, ''), 'font-medium text-base text-ink');
  });

  test('exactly one colour class survives, whatever the caller passes', () => {
    const countColours = (s: string) => s.split(/\s+/).filter((c) => hasTextColor(c)).length;
    for (const cls of ['', 'text-xs', 'text-canvas', 'text-textOnInverse/70', 'text-sm text-muted', 'text-inflow font-bold']) {
      assert.equal(countColours(resolveTextClass(body, cls)), 1, `"${cls}"`);
    }
  });

  test('size and weight work the same way: big bold headings are not overridden by the body defaults', () => {
    // the screenshot bug: "Internship" rendered at text-base / font-medium instead of text-4xl / font-bold
    assert.equal(resolveTextClass(body, 'font-bold text-4xl'), 'text-ink font-bold text-4xl');
    assert.equal(resolveTextClass(body, 'text-[10px] font-semibold text-textOnInverse'), 'text-[10px] font-semibold text-textOnInverse');
    assert.equal(resolveTextClass('font-bold text-5xl text-ink', 'text-4xl'), 'font-bold text-ink text-4xl'); // hero → 4xl keeps its weight
    assert.equal(resolveTextClass('font-semibold text-label uppercase text-muted', 'text-xs'), 'font-semibold uppercase text-muted text-xs');
    assert.equal(resolveTextClass(caption, 'text-sm'), 'font-regular text-muted text-sm');
  });

  test('size and weight detection: real classes yes, layout/colour classes no', () => {
    for (const c of ['text-xs', 'text-sm', 'text-base', 'text-lg', 'text-xl', 'text-2xl', 'text-9xl', 'text-caption', 'text-label', 'text-[11px]', 'text-[1.5rem]']) assert.ok(hasFontSize(c), c);
    for (const c of ['text-ink', 'text-center', 'text-left', 'text-textOnInverse', 'text-alert', 'font-bold']) assert.equal(hasFontSize(c), false, c);
    for (const c of ['font-thin', 'font-normal', 'font-regular', 'font-medium', 'font-semibold', 'font-bold', 'font-extrabold']) assert.ok(hasFontWeight(c), c);
    for (const c of ['text-xs', 'font-mono', 'font-sans', 'uppercase']) assert.equal(hasFontWeight(c), false, c);
  });

  test('at most one colour, one size and one weight survive, whatever is passed', () => {
    const count = (s: string, fn: (c: string) => boolean) => s.split(/\s+/).filter(fn).length;
    for (const cls of ['', 'text-4xl', 'font-bold', 'text-4xl font-bold text-alert', 'text-[11px] text-muted font-semibold', 'text-xs']) {
      const out = resolveTextClass(body, cls);
      assert.equal(count(out, hasTextColor), 1, `colour "${cls}"`);
      assert.equal(count(out, hasFontSize), 1, `size "${cls}"`);
      assert.equal(count(out, hasFontWeight), 1, `weight "${cls}"`);
    }
  });

  test('the resolver knows every colour token in tokens.js', () => {
    assert.deepEqual([...TEXT_COLOR_TOKENS].sort(), Object.keys(tokens.colors).sort());
  });
});

// WCAG relative luminance / contrast ratio
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe('token contrast', () => {
  const c = tokens.colors;

  test('the inverse pair is high-contrast (AAA), and the old combination really was blank', () => {
    assert.ok(ratio(c.textOnInverse, c.surfaceInverse) >= 7, `inverse pair ${ratio(c.textOnInverse, c.surfaceInverse).toFixed(1)}:1`);
    assert.ok(ratio(c.ink, c.surfaceInverse) < 1.2, 'ink on a light surface is invisible — never use it there');
  });

  test('everyday text on dark surfaces is readable', () => {
    for (const bg of [c.canvas, c.surface, c.elevated]) {
      assert.ok(ratio(c.ink, bg) >= 7, `ink on ${bg}`);
      assert.ok(ratio(c.muted, bg) >= 4.5, `muted on ${bg}`);
    }
    for (const sem of [c.inflow, c.outflow, c.alert]) assert.ok(ratio(sem, c.canvas) >= 4.5, `${sem} on canvas`);
  });
});

// ---------------------------------------------------------------------------------------
// Source audit
// ---------------------------------------------------------------------------------------

type Violation = { line: number; why: string };

const indentOf = (line: string) => line.length - line.trimStart().length;

/**
 * The lines of the JSX element whose opening tag mentions a light fill on line `i`: from the line
 * that starts the tag (`<Pressable`) to the line that closes it, found by indentation (children are
 * indented deeper than the tag; the closing `</Tag>` / `/>` sits at the tag's own indentation).
 * No fixed line window, so a tall button can't hide a wrongly coloured child.
 */
function elementBlock(lines: string[], i: number): { start: number; lines: string[] } {
  let s = i;
  while (s > 0 && !/^\s*(?:\{[^<]*)?<[A-Za-z]/.test(lines[s] ?? '')) s--;
  const indent = indentOf(lines[s] ?? '');
  let e = s;
  const opening = lines[s] ?? '';
  const closesOnOwnLine = /\/>\s*$/.test(opening) || /<\/[A-Za-z.]+>\s*\}?\)?\s*$/.test(opening);
  if (!closesOnOwnLine) {
    for (e = s + 1; e < lines.length; e++) {
      const l = lines[e] ?? '';
      if (l.trim() !== '' && indentOf(l) <= indent && /^\s*(?:<\/|\/>)/.test(l)) break;
    }
  }
  return { start: s, lines: lines.slice(s, Math.min(e, lines.length - 1) + 1) };
}

/** A light fill: the inverse token, or a solid light/pastel colour given through `style`. */
const LIGHT_FILL = /\bbg-surfaceInverse\b|backgroundColor:\s*(?:Colors\.(?:surfaceInverse|ink)\b|Pastels\.|CategoryColors|'#(?:fff|FFF|FFFFFF|F5F5F5|f5f5f5)')/;

export function auditSource(source: string): Violation[] {
  const lines = source.split('\n');
  const out: Violation[] = [];
  const seen = new Set<string>();
  const add = (line: number, why: string) => {
    if (!seen.has(`${line}:${why}`)) {
      seen.add(`${line}:${why}`);
      out.push({ line, why });
    }
  };
  lines.forEach((text, i) => {
    const n = i + 1;
    if (/\bbg-ink\b/.test(text)) add(n, 'light fill `bg-ink`: use `bg-surfaceInverse`');
    if (/\bbg-white\b|\bbg-\[#(?:fff|FFF|F5F5F5|f5f5f5)/.test(text)) add(n, 'hard-coded light fill: use `bg-surfaceInverse`');
    if (/\btext-canvas\b/.test(text)) add(n, '`text-canvas` loses to the default ink colour: use `text-textOnInverse`');
    if (/color=\{Colors\.canvas\}/.test(text)) add(n, 'icon on a light surface must use `Colors.textOnInverse`');

    // a self-closing element (e.g. a checkbox dot or a divider tick) has no children to check
    if (LIGHT_FILL.test(text) && !/\/>\s*$/.test(text)) {
      const block = elementBlock(lines, i);
      block.lines.forEach((b, k) => {
        const ln = block.start + k + 1;
        if (/<(?:Ionicons|MaterialCommunityIcons)\b/.test(b) && !/Colors\.textOnInverse/.test(b)) add(ln, 'icon on a light surface must be `Colors.textOnInverse`');
        if (/<(?:AppText|Amount)\b/.test(b) && !/textOnInverse/.test(b)) add(ln, 'AppText on a light surface must set `text-textOnInverse`');
        if (/<Text\b/.test(b) && !/textOnInverse/.test(b)) add(ln, 'raw <Text> on a light surface must set `text-textOnInverse`');
        if (/\btext-(?:ink|muted|inflow|outflow|alert)\b/.test(b) && !/textOnInverse/.test(b)) add(ln, 'ink/muted/semantic text on a light surface is invisible or unreadable');
        if (/\bstyle=\{\{[^}]*\bcolor:/.test(b) && /<(?:AppText|Text|Amount)\b/.test(b)) add(ln, 'inline `style={{ color }}` on text in a light surface: use `text-textOnInverse`');
      });
    }
  });
  return out;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return /\.tsx$/.test(name) ? [p] : [];
  });
}

describe('source audit: light surfaces carry dark text and icons', () => {
  test('the audit catches the original bug patterns', () => {
    assert.equal(auditSource(`<Pressable className="rounded-full bg-ink px-4"><AppText className="text-canvas">Go</AppText></Pressable>`).length, 2);
    assert.equal(auditSource(`<Pressable className="bg-surfaceInverse">\n<AppText className="font-semibold">Go</AppText>\n</Pressable>`).length, 1);
    assert.equal(auditSource(`<Pressable className="bg-surfaceInverse">\n<Ionicons name="add" color={Colors.ink} />\n</Pressable>`).length, 1);
    assert.equal(auditSource(`<Pressable className="bg-surfaceInverse">\n<MaterialCommunityIcons name="plus" color={Colors.ink} />\n</Pressable>`).length, 1);
    assert.equal(auditSource(`<View className="bg-surfaceInverse">\n<AppText className="text-ink">x</AppText>\n</View>`).length, 2);
  });

  test('catches a wrong child however far down the element it is (no fixed line window)', () => {
    const tall = `<Pressable
  accessibilityRole="button"
  onPress={go}
  className="h-14 items-center bg-surfaceInverse">
  <View>
    <View>
      <View>
        <View>
          <Ionicons name="add" size={14} color={Colors.ink} />
        </View>
      </View>
    </View>
  </View>
</Pressable>
<AppText className="text-ink">after the button: not its child</AppText>`;
    assert.deepEqual(auditSource(tall).map((v) => v.line), [9]);
  });

  test('catches raw <Text>, inline colours and solid light fills set through style', () => {
    assert.equal(auditSource(`<View className="bg-surfaceInverse">\n<Text>Go</Text>\n</View>`).length, 1);
    assert.equal(auditSource(`<View className="bg-surfaceInverse">\n<AppText className="text-textOnInverse" style={{ color: Colors.ink }}>Go</AppText>\n</View>`).length, 1);
    assert.equal(auditSource(`<View style={{ backgroundColor: Colors.ink }}>\n<AppText>Go</AppText>\n</View>`).length, 1);
    assert.equal(auditSource(`<View style={{ backgroundColor: Pastels.sage }}>\n<AppText>Go</AppText>\n</View>`).length, 1);
    assert.equal(auditSource(`<View className="bg-surfaceInverse">\n<Amount paise={1} />\n</View>`).length, 1);
  });

  test('conditional light fills (selected pills) are checked too', () => {
    const chip = `<Pressable
  className={\`h-11 rounded-full \${selected ? 'border-surfaceInverse bg-surfaceInverse' : 'bg-surface'}\`}>
  <AppText className={\`font-semibold \${selected ? 'text-ink' : 'text-ink'}\`}>{label}</AppText>
</Pressable>`;
    assert.ok(auditSource(chip).length >= 1); // the AppText has no textOnInverse (and says text-ink)
  });

  test('a self-closing light element is fine, and its sibling text is not its child', () => {
    assert.deepEqual(auditSource(`<View className="h-5 w-5 bg-surfaceInverse" />
<AppText>Sibling</AppText>`), []);
  });

  test('the audit passes correct code', () => {
    assert.deepEqual(
      auditSource(`<Pressable className="rounded-full bg-surfaceInverse">\n<Ionicons name="checkmark" color={Colors.textOnInverse} />\n<AppText className="text-textOnInverse">Received</AppText>\n</Pressable>`),
      [],
    );
  });

  test('no screen or component in src/ has a light surface with the wrong text or icon colour', () => {
    const root = new URL('../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
    const problems: string[] = [];
    for (const file of sourceFiles(root)) {
      for (const v of auditSource(readFileSync(file, 'utf8'))) problems.push(`${file.replace(root, 'src/')}:${v.line} ${v.why}`);
    }
    assert.deepEqual(problems, []);
  });
});
