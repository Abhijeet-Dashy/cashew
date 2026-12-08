/** Pure rules for the Add Transaction screen's smart bottom bar. */

export type AddMode = 'expense' | 'income' | 'transfer';

export type CtaKind = 'enter-amount' | 'select-category' | 'save';

export type Cta = {
  kind: CtaKind;
  label: string;
  /** Only a `save` CTA can be disabled; the other two are always a way forward. */
  enabled: boolean;
};

const SAVE_LABEL: Record<AddMode, string> = {
  expense: 'Save Expense',
  income: 'Save Income',
  transfer: 'Save Transfer',
};

/**
 * What the pinned bottom button says and does:
 *  1. no amount yet            → "Enter Amount"   (re-opens the numpad)
 *  2. expense without category → "Select Category" (opens the category picker)
 *  3. otherwise                → "Save Expense / Income / Transfer" (enabled once `canSave`)
 *
 * The amount comes first because that is the order the screen is filled in: numpad, then the rest.
 */
export function resolveCta(input: { mode: AddMode; amount: number | null; hasCategory: boolean; canSave: boolean }): Cta {
  if (input.amount === null) return { kind: 'enter-amount', label: 'Enter Amount', enabled: true };
  if (input.mode === 'expense' && !input.hasCategory) return { kind: 'select-category', label: 'Select Category', enabled: true };
  return { kind: 'save', label: SAVE_LABEL[input.mode], enabled: input.canSave };
}

/** "07", "42" and "PM" for the HH : MM time pills (12-hour, matching the rest of the app). */
export function timeParts(d: Date): { hh: string; mm: string; meridiem: 'AM' | 'PM' } {
  const h = d.getHours();
  return {
    hh: String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0'),
    mm: String(d.getMinutes()).padStart(2, '0'),
    meridiem: h < 12 ? 'AM' : 'PM',
  };
}

/** `base` moved to the calendar day of `picked`, keeping its time of day. */
export function withPickedDate(base: Date, picked: Date): Date {
  return new Date(picked.getFullYear(), picked.getMonth(), picked.getDate(), base.getHours(), base.getMinutes(), base.getSeconds(), base.getMilliseconds());
}

/** `base` moved to the time of day of `picked`, keeping its calendar day. */
export function withPickedTime(base: Date, picked: Date): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate(), picked.getHours(), picked.getMinutes(), 0, 0);
}
