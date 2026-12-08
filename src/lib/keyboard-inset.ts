/**
 * The geometry of keyboard avoidance. A view should only move by the part of it the keyboard still
 * covers: whether the OS resized the window or not is measured, never assumed, so the two can't
 * stack into a double shift.
 */

/** How far up from the bottom of the screen the keyboard reaches. */
export function coveredByKeyboard(reportedHeight: number, bottomInset: number, os: string): number {
  if (reportedHeight <= 0) return 0;
  // Android's keyboard events leave the navigation bar under the keyboard out of the height.
  return os === 'android' ? reportedHeight + bottomInset : reportedHeight;
}

/**
 * What is left to avoid after any resizing the OS already did.
 * `fullHeight` is the container with the keyboard closed, `currentHeight` the container now.
 */
export function keyboardOverlap(covered: number, fullHeight: number, currentHeight: number): number {
  if (currentHeight <= 0) return 0; // not laid out yet
  const alreadyResized = Math.max(0, fullHeight - currentHeight);
  return Math.max(0, covered - alreadyResized);
}
