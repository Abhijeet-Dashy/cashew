import { describe, expect, test } from 'vitest';

import { contrastRatio } from '@/lib/color';

import { CATEGORY_PALETTE } from './category-palette';
import { DEFAULT_CATEGORIES } from './default-categories';
import { FALLBACK_ICON, LEGACY_ICON_ALIASES, isValidIconName, resolveIconName } from './icon-resolve';
import { ALL_ICONS, ICON_GROUPS, searchIcons, type IconGroup } from './iconCatalog';
import { useIconPicker } from '@/store/icon-picker';

const namesOf = (groups: readonly IconGroup[]) => groups.flatMap((g) => g.icons.map((i) => i.name));

describe('icon catalog integrity', () => {
  test('has 120+ icons across the 8 sections', () => {
    expect(ALL_ICONS.length).toBeGreaterThanOrEqual(120);
    expect(ICON_GROUPS.map((g) => g.title)).toEqual([
      'Food & Drink', 'Travel & Transit', 'Shopping & Home', 'Bills & Finance',
      'Health & Grooming', 'Entertainment & Media', 'Work & Tech', 'General & Misc',
    ]);
  });

  test('every entry has a non-empty valid MaterialCommunityIcons name, a group and keywords', () => {
    for (const g of ICON_GROUPS) {
      expect(g.id.trim(), 'group id').not.toBe('');
      expect(g.title.trim(), 'group title').not.toBe('');
      expect(g.icons.length, g.title).toBeGreaterThan(0);
    }
    for (const i of ALL_ICONS) {
      expect(i.name.trim(), 'icon name').not.toBe('');
      expect(isValidIconName(i.name), `${i.name} exists in MaterialCommunityIcons`).toBe(true);
      expect(i.groupId.trim(), `${i.name} group`).not.toBe('');
      expect(i.groupTitle.trim(), `${i.name} group title`).not.toBe('');
      expect(i.keywords.length, `${i.name} keywords`).toBeGreaterThan(0);
      expect(i.keywords.every((k) => k.trim() !== ''), `${i.name} keywords non-blank`).toBe(true);
    }
  });

  test('no icon is listed twice', () => {
    const names = ALL_ICONS.map((i) => i.name);
    expect(new Set(names).size).toBe(names.length);
  });

  test('the icons the spec calls out are all there, and every default category icon can be picked', () => {
    const have = new Set(ALL_ICONS.map((i) => i.name));
    for (const wanted of ['silverware-fork-knife', 'airplane', 'washing-machine', 'scale-balance', 'content-cut', 'heart-pulse', 'shape-outline', 'briefcase-outline', 'movie-open-outline']) {
      expect(have.has(wanted), wanted).toBe(true);
    }
    for (const d of DEFAULT_CATEGORIES) expect(have.has(d.icon), `${d.name} → ${d.icon}`).toBe(true);
  });
});

describe('icon search', () => {
  test('an empty or blank query returns every group untouched', () => {
    expect(searchIcons('')).toEqual(ICON_GROUPS);
    expect(searchIcons('   ')).toEqual(ICON_GROUPS);
  });

  test('matches by icon NAME', () => {
    expect(namesOf(searchIcons('pizza'))).toContain('pizza');
    expect(namesOf(searchIcons('airplane'))).toEqual(['airplane']);
    expect(namesOf(searchIcons('washing-machine'))).toEqual(['washing-machine']);
  });

  test('matches by keyword TAG even when the name does not contain the word', () => {
    // none of these words appear in the glyph name — only in the tags
    expect(namesOf(searchIcons('haircut'))).toEqual(['content-cut']);
    expect(namesOf(searchIcons('gym'))).toContain('dumbbell');
    expect(namesOf(searchIcons('netflix'))).toContain('television');
    expect(namesOf(searchIcons('petrol'))).toContain('gas-station-outline');
    expect(namesOf(searchIcons('rupee'))).toContain('currency-inr');
    expect(namesOf(searchIcons('chai'))).toContain('coffee-outline');
  });

  test('is case- and hyphen-insensitive, and every term must match', () => {
    expect(namesOf(searchIcons('COFFEE'))).toEqual(namesOf(searchIcons('coffee')));
    expect(namesOf(searchIcons('fork knife'))).toEqual(['silverware-fork-knife']);
    expect(namesOf(searchIcons('fork-knife'))).toEqual(['silverware-fork-knife']);
    expect(namesOf(searchIcons('hair cut'))).toEqual(['content-cut']);
    expect(namesOf(searchIcons('hair zebra'))).toEqual([]); // second term matches nothing → nothing
  });

  test('results are accurate: only icons that really match, and ALL icons that match (checked against a brute-force reference)', () => {
    const norm = (s: string) => s.toLowerCase().replace(/[-_]+/g, ' ');
    for (const q of ['coffee', 'bus', 'gym', 'hair', 'home', 'cash', 'game', 'o', 'tool', 'pet']) {
      const expected = ALL_ICONS.filter((i) => norm(i.name).includes(q) || i.keywords.some((k) => norm(k).includes(q))).map((i) => i.name);
      expect(namesOf(searchIcons(q)).sort(), q).toEqual(expected.sort());
      expect(expected.length, `"${q}" should hit something`).toBeGreaterThan(0);
    }
  });

  test('the spec\'s example searches each find something sensible, and unrelated icons are excluded', () => {
    expect(namesOf(searchIcons('coffee'))).toContain('coffee-outline');
    expect(namesOf(searchIcons('coffee'))).not.toContain('airplane');
    expect(namesOf(searchIcons('bus'))).toContain('bus');
    expect(namesOf(searchIcons('hair'))).toContain('content-cut');
    expect(namesOf(searchIcons('hair'))).not.toContain('pizza');
  });

  test('groups with no matches are dropped, keeping the matching group intact', () => {
    const out = searchIcons('haircut');
    expect(out.map((g) => g.id)).toEqual(['health']);
    expect(searchIcons('qqqzzz')).toEqual([]);
  });
});

describe('icon resolution (the one renderer\'s fallback rules)', () => {
  test('a valid MaterialCommunityIcons name passes through unchanged', () => {
    expect(resolveIconName('silverware-fork-knife')).toBe('silverware-fork-knife');
    expect(resolveIconName('washing-machine')).toBe('washing-machine');
  });

  test('legacy keys from earlier versions map to real glyphs', () => {
    for (const [legacy, target] of Object.entries(LEGACY_ICON_ALIASES)) {
      expect(isValidIconName(target), `${legacy} → ${target}`).toBe(true);
      expect(resolveIconName(legacy)).toBe(target);
    }
    expect(resolveIconName('utensils')).toBe('silverware-fork-knife');
  });

  test('anything unknown, empty or hostile falls back to shape-outline', () => {
    expect(FALLBACK_ICON).toBe('shape-outline');
    expect(isValidIconName(FALLBACK_ICON)).toBe(true);
    for (const bad of ['not-a-real-icon', '', 'ionicons-only-name', 'constructor', 'toString', '__proto__', null, undefined]) {
      expect(resolveIconName(bad as string | null | undefined), String(bad)).toBe('shape-outline');
    }
  });
});

describe('colour palette', () => {
  test('has 16–20 unique, valid hex swatches including every default category colour', () => {
    expect(CATEGORY_PALETTE.length).toBeGreaterThanOrEqual(16);
    expect(CATEGORY_PALETTE.length).toBeLessThanOrEqual(20);
    expect(new Set(CATEGORY_PALETTE).size).toBe(CATEGORY_PALETTE.length);
    for (const c of CATEGORY_PALETTE) expect(c).toMatch(/^#[0-9A-F]{6}$/);
    for (const d of DEFAULT_CATEGORIES) expect(CATEGORY_PALETTE).toContain(d.color);
  });

  test('swatches are readable on #050505 (badge icons are drawn at full saturation)', () => {
    for (const c of CATEGORY_PALETTE) expect(contrastRatio(c, '#050505'), `${c} contrast on black`).toBeGreaterThan(4.5);
  });
});

describe('icon picker hand-off store', () => {
  test('editor opens a session, picker picks, editor takes the result exactly once', () => {
    useIconPicker.getState().open('editor-1', 'airplane', '#7C9CE5');
    expect(useIconPicker.getState().session).toEqual({ owner: 'editor-1', current: 'airplane', color: '#7C9CE5' });
    expect(useIconPicker.getState().picked).toBeNull();

    useIconPicker.getState().pick('bus');
    expect(useIconPicker.getState().take('editor-1')).toBe('bus');
    expect(useIconPicker.getState().take('editor-1')).toBeNull(); // consumed
  });

  test('a stacked editor underneath cannot steal the choice, and the owner still gets it afterwards', () => {
    useIconPicker.getState().open('child-editor', 'heart-outline', '#E07A9A');
    useIconPicker.getState().pick('pizza');
    expect(useIconPicker.getState().take('parent-editor')).toBeNull();
    expect(useIconPicker.getState().take('child-editor')).toBe('pizza');
  });

  test('opening a new session discards a stale, never-taken choice', () => {
    useIconPicker.getState().open('a', 'bus', '#7C9CE5');
    useIconPicker.getState().pick('pizza');
    useIconPicker.getState().open('a', 'shape-outline', '#B8A898');
    expect(useIconPicker.getState().take('a')).toBeNull();
  });
});
