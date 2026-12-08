/** Small hex-colour maths shared by cards and badges. Pure, so contrast rules are unit-testable. */

const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

type RGB = [number, number, number];
const channels = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;

/** `amount` (0–1) of `other` mixed into `base`. */
export function mixHex(base: string, other: string, amount: number): string {
  const a = channels(base);
  const b = channels(other);
  return `#${a
    .map((v, i) => Math.round(v + (b[i]! - v) * amount).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = channels(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as RGB;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
