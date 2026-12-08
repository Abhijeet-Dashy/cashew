import { describe, expect, test } from 'vitest';

import { dockSlotWidths } from './dock';

/** The room the four tabs share: the screen minus the dock's margins, pill padding and "+" button. */
const area = (screen: number) => screen - 112;

describe('floating dock tab widths', () => {
  test('a typical phone: the active tab is capped and the three idle tabs are equal', () => {
    expect(dockSlotWidths(area(411))).toEqual({ active: 108, idle: (299 - 108) / 3 });
  });

  test('the four tabs always fill the pill exactly, so none can be left larger than the rest', () => {
    for (const screen of [320, 360, 393, 411, 480, 800]) {
      const { active, idle } = dockSlotWidths(area(screen));
      expect(active + 3 * idle).toBeCloseTo(area(screen));
      expect(idle).toBeLessThanOrEqual(active);
    }
  });

  test('a very narrow screen shrinks the active tab so idle tabs stay tappable', () => {
    expect(dockSlotWidths(area(320))).toEqual({ active: 100, idle: 36 });
  });
});
