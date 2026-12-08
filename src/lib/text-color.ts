/**
 * Which style wins when a Text has both a default (from its variant) and one passed in.
 *
 * Two Tailwind classes of the same kind on one element do NOT resolve by the order you write
 * them: the winner is whichever the generated stylesheet declares last. That bit us three ways:
 *  - colour:  `text-ink` is declared after `text-canvas`, so a dark label on a white button
 *    rendered white;
 *  - size:    `text-base` is declared after `text-4xl`, so big headings rendered at body size;
 *  - weight:  `font-medium` is declared after `font-bold`, so bold text rendered medium.
 * The fix is to never send two of a kind: for each of colour, size and weight, if the caller
 * supplies one, the variant's default of that kind is dropped.
 */

/** Every colour name from tokens.js (kept in sync by a test). */
export const TEXT_COLOR_TOKENS = [
  'canvas', 'surface', 'elevated', 'border', 'ink', 'muted', 'inflow', 'outflow', 'alert',
  'surfaceInverse', 'textOnInverse',
] as const;

const tokenList = TEXT_COLOR_TOKENS.join('|');

// String.raw keeps the backslashes: in a plain template literal "\s" silently becomes "s".
/** `text-ink`, `text-canvas/70`, `text-pastel-sage`, `text-[#050505]` */
const COLOR_CLASS = new RegExp(
  String.raw`(?:^|\s)text-(?:(?:${tokenList})(?:/\d+)?|pastel-[a-zA-Z]+(?:/\d+)?|\[#[0-9a-fA-F]{3,8}\])(?=\s|$)`,
);
/** `text-xs` … `text-9xl`, the custom `text-caption` / `text-label`, and arbitrary `text-[11px]` */
const SIZE_CLASS = /(?:^|\s)text-(?:xs|sm|base|lg|xl|[2-9]xl|caption|label|\[\d+(?:\.\d+)?(?:px|rem)\])(?=\s|$)/;
/** `font-bold`, `font-semibold`, the custom `font-regular`, … */
const WEIGHT_CLASS = /(?:^|\s)font-(?:thin|extralight|light|normal|regular|medium|semibold|bold|extrabold|black)(?=\s|$)/;

export const hasTextColor = (className: string) => COLOR_CLASS.test(className);
export const hasFontSize = (className: string) => SIZE_CLASS.test(className);
export const hasFontWeight = (className: string) => WEIGHT_CLASS.test(className);

/** Variant classes + caller classes, with at most one colour, one size and one weight. */
export function resolveTextClass(variantClass: string, className: string): string {
  const drop: ((c: string) => boolean)[] = [];
  if (hasTextColor(className)) drop.push(hasTextColor);
  if (hasFontSize(className)) drop.push(hasFontSize);
  if (hasFontWeight(className)) drop.push(hasFontWeight);

  const base = drop.length
    ? variantClass
        .split(/\s+/)
        .filter((c) => !drop.some((isKind) => isKind(c)))
        .join(' ')
    : variantClass;
  return `${base} ${className}`.trim();
}
