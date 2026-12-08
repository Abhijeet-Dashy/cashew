/** Widths of the floating dock's tabs. */

/** The expanded tab stops growing here (enough for "Activity" / "Insights"). */
const ACTIVE_WIDTH = 108;
const IDLE_MIN_WIDTH = 36;

/**
 * One expanded tab and three equal idle ones that together fill `area` exactly.
 *
 * Both states are a plain width on purpose. Switching a tab between `width` and `flex` styles left the
 * tab that was active at launch stuck at the expanded size after it lost focus.
 */
export function dockSlotWidths(area: number): { active: number; idle: number } {
  // never narrower than a quarter, so on a very wide screen the idle tabs can't outgrow the active one
  const active = Math.max(area / 4, Math.min(ACTIVE_WIDTH, area - 3 * IDLE_MIN_WIDTH));
  return { active, idle: (area - active) / 3 };
}
