/** Money is stored as integer paise. These helpers convert at the UI boundary. */

export const PAISE_PER_RUPEE = 100;

/** Rupees (possibly fractional, e.g. typed by the user) → integer paise. */
export function toPaise(rupees: number): number {
  return Math.round(rupees * PAISE_PER_RUPEE);
}

export function toRupees(paise: number): number {
  return paise / PAISE_PER_RUPEE;
}

/** Indian digit grouping: 1,25,000 — last three digits, then pairs. */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${lastThree}`;
}

/**
 * Formats paise as ₹ with Indian grouping.
 * Whole rupees drop the decimals (₹10,000); anything with paise shows both (₹10,000.50).
 */
export function formatINR(paise: number, opts: { sign?: boolean } = {}): string {
  const negative = paise < 0;
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / PAISE_PER_RUPEE);
  const remainder = abs % PAISE_PER_RUPEE;

  const body = groupIndian(String(rupees));
  const frac = remainder === 0 ? '' : `.${String(remainder).padStart(2, '0')}`;
  const prefix = negative ? '-' : opts.sign && abs > 0 ? '+' : '';
  return `${prefix}₹${body}${frac}`;
}

/**
 * Live display for an in-progress typed amount: groups the whole part the Indian way while
 * preserving a trailing "." or partial decimals as typed ("1250." → "1,250.").
 */
export function formatAmountInput(raw: string): string {
  if (raw === '') return '0';
  const [intPart = '0', decPart] = raw.split('.');
  const grouped = groupIndian(intPart);
  return decPart === undefined ? grouped : `${grouped}.${decPart}`;
}

/**
 * Parses a user-typed amount string ("1250", "1,250.5") into paise.
 * Returns null for empty / invalid / zero input so callers can disable Save.
 */
export function parseAmountInput(input: string): number | null {
  const cleaned = input.replace(/[,₹\s]/g, '');
  if (!/^\d*\.?\d{0,2}$/.test(cleaned) || cleaned === '' || cleaned === '.') return null;
  const paise = toPaise(Number(cleaned));
  return paise > 0 ? paise : null;
}
