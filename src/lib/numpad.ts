/** Rules for the custom numeric keypad. Operates on the raw typed string ("1250.5"). */

export type NumpadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'back';

const MAX_INTEGER_DIGITS = 9; // up to ₹99,99,99,999
const MAX_DECIMALS = 2;

export function applyKey(current: string, key: NumpadKey): string {
  if (key === 'back') return current.slice(0, -1);

  if (key === '.') {
    if (current.includes('.')) return current;
    return current === '' ? '0.' : `${current}.`;
  }

  const [intPart = '', decPart] = current.split('.');
  if (decPart !== undefined) {
    return decPart.length >= MAX_DECIMALS ? current : current + key;
  }
  // "0" followed by a digit replaces the zero (no "05")
  if (intPart === '0') return key === '0' ? current : key;
  if (intPart.length >= MAX_INTEGER_DIGITS) return current;
  return current + key;
}
