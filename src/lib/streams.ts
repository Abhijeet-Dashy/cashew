/**
 * Income streams: where recurring or one-off money is expected to land. Pure rules; the DB
 * layer applies `planStreamReceived` atomically.
 */
import { FinanceError, assertAmount, planIncome, type AccountState, type IncomePlan } from './accounting';
import { formatINR } from './money';

export type StreamRecurrence = 'recurring' | 'one_time';

export type StreamState = {
  amount: number;
  recurrence: StreamRecurrence;
  expectedDay: number | null;
  lastReceivedAt: number | null;
  isCompleted: boolean;
  /** Optional custom window: first and last day, both local midnight, inclusive. */
  startDate?: number | null;
  endDate?: number | null;
};

/** True when `lastReceivedAt` falls in the same calendar month (local time) as `now`. */
export function receivedThisMonth(lastReceivedAt: number | null, now: Date): boolean {
  if (lastReceivedAt === null) return false;
  const d = new Date(lastReceivedAt);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
}

/**
 * - `completed`: a one-time stream that has been received — nothing left to do.
 * - `received`: a recurring stream already paid this month (resets by itself next month).
 * - `due`: waiting for its money.
 */
export type StreamStatus = 'due' | 'received' | 'completed';

export function streamStatus(s: Pick<StreamState, 'recurrence' | 'isCompleted' | 'lastReceivedAt'>, now: Date): StreamStatus {
  if (s.recurrence === 'one_time') return s.isCompleted ? 'completed' : 'due';
  return receivedThisMonth(s.lastReceivedAt, now) ? 'received' : 'due';
}

export type StreamReceivedPlan = IncomePlan & {
  lastReceivedAt: number;
  /** One-time streams complete on receipt; recurring ones never do. */
  isCompleted: boolean;
};

/**
 * Receiving a stream credits its full expected amount to its target account — the account's
 * balance and nothing else: income never touches a category.
 */
export function planStreamReceived(stream: StreamState, account: AccountState, now: Date): StreamReceivedPlan {
  if (stream.recurrence === 'one_time' && stream.isCompleted) {
    throw new FinanceError('This one-time stream has already been received.');
  }
  const income = planIncome(account, stream.amount);
  return { ...income, lastReceivedAt: now.getTime(), isCompleted: stream.recurrence === 'one_time' };
}

export type StreamTransferPlan = {
  newFromAmount: number;
  newToAmount: number;
  snapshot: {
    fromStreamAmountBefore: number;
    fromStreamAmountAfter: number;
    toStreamAmountBefore: number;
    toStreamAmountAfter: number;
  };
};

/**
 * Source → Source: moves allocation only — no account or category is involved. The source has to
 * keep something, because a stream's amount must stay above zero.
 */
export function planStreamTransfer(
  from: { id: number; name: string; amount: number },
  to: { id: number; amount: number },
  amount: number,
): StreamTransferPlan {
  if (from.id === to.id) throw new FinanceError('Pick two different sources.');
  assertAmount(amount);
  if (amount >= from.amount) {
    throw new FinanceError(`Move less than ${formatINR(from.amount)} — ${from.name} has to keep something.`);
  }
  const newFromAmount = from.amount - amount;
  const newToAmount = to.amount + amount;
  return {
    newFromAmount,
    newToAmount,
    snapshot: {
      fromStreamAmountBefore: from.amount,
      fromStreamAmountAfter: newFromAmount,
      toStreamAmountBefore: to.amount,
      toStreamAmountAfter: newToAmount,
    },
  };
}

/** Validates a stream's editable fields. Returns the cleaned expected day. */
export function validateStream(input: {
  name: string;
  amount: number;
  recurrence: StreamRecurrence;
  expectedDay?: number | null;
  startDate?: number | null;
  endDate?: number | null;
}): number | null {
  if (!input.name.trim()) throw new FinanceError('Give the stream a name.');
  assertAmount(input.amount);
  const { startDate, endDate } = input;
  if (startDate != null && endDate != null && endDate < startDate) {
    throw new FinanceError('The end date can’t be before the start date.');
  }
  if (input.recurrence === 'one_time') return null;
  const day = input.expectedDay ?? null;
  if (day !== null && (!Number.isInteger(day) || day < 1 || day > 31)) {
    throw new FinanceError('Expected day must be between 1 and 31.');
  }
  return day;
}

const ordinal = (n: number) => {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
};

/** "Monthly · 5th", "Monthly", "One-time". */
export function recurrenceLabel(s: Pick<StreamState, 'recurrence' | 'expectedDay'>): string {
  if (s.recurrence === 'one_time') return 'One-time';
  return s.expectedDay ? `Monthly · ${ordinal(s.expectedDay)}` : 'Monthly';
}

// ---------------------------------------------------------------------------------------
// Spending progress & dates for the Home card
// ---------------------------------------------------------------------------------------

export type StreamTxLike = {
  type: string;
  amount: number;
  streamId: number | null;
  timestamp: number;
  /** Creation order, and the two ends of a source transfer. */
  id?: number;
  fromStreamId?: number | null;
  toStreamId?: number | null;
};
/** Money coming back against a stream-tagged split (a friend paying you back). */
export type StreamCredit = { amount: number; timestamp: number };

export type StreamProgress = {
  /** NET spent in the window: the stream's expenses minus repayments credited back. */
  spent: number;
  /**
   * What was actually received in the window (adjusted by later source transfers), or the expected
   * amount if nothing has arrived yet.
   */
  total: number;
  /** spent / total, clamped to 0–1 for the bar. */
  fraction: number;
  over: boolean;
  /** When the money arrived in the window; null if it hasn't yet. */
  receivedAt: number | null;
  /** When the window ends / next payment is due; null for one-time streams with no end date. */
  endDate: Date | null;
};

const DAY_MS = 86_400_000;
const daysInMonth = (year: number, month0: number) => new Date(year, month0 + 1, 0).getDate();

/** Local midnight of the day containing `ts`. */
export const startOfDay = (ts: number) => {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const nextDayStart = (ts: number) => {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};

/** `day` of the month `monthOffset` months from `base`, clamped to that month's length (31 → 28 in Feb). */
function dayInMonth(base: Date, monthOffset: number, day: number): Date {
  const first = new Date(base.getFullYear(), base.getMonth() + monthOffset, 1);
  return new Date(first.getFullYear(), first.getMonth(), Math.min(day, daysInMonth(first.getFullYear(), first.getMonth())));
}

/**
 * The end of a stream's current period: when its next payment is expected.
 * - one-time: no end date.
 * - recurring and received: the same expected day next month (or the day it arrived, if no day is set).
 * - recurring and still due: its expected day this month (none if no day is set).
 */
export function streamEndDate(
  s: Pick<StreamState, 'recurrence' | 'expectedDay'>,
  receivedAt: number | null,
  now: Date,
): Date | null {
  if (s.recurrence === 'one_time') return null;
  if (receivedAt !== null) {
    const got = new Date(receivedAt);
    return dayInMonth(got, 1, s.expectedDay ?? got.getDate());
  }
  return s.expectedDay ? dayInMonth(now, 0, s.expectedDay) : null;
}

export type StreamWindow = {
  /** Inclusive start (epoch ms); -Infinity when the stream has no start. */
  start: number;
  /** EXCLUSIVE end (epoch ms: midnight after the last day); null when open-ended. */
  end: number | null;
  /** True when the user set their own dates. */
  custom: boolean;
};

/**
 * The period a stream's numbers cover. A custom window (start and/or end date) wins; otherwise
 * a recurring stream covers the current calendar month and a one-time stream is open-ended.
 */
export function streamWindow(
  s: Pick<StreamState, 'recurrence' | 'startDate' | 'endDate'>,
  now: Date,
): StreamWindow {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const recurring = s.recurrence === 'recurring';
  if (s.startDate != null || s.endDate != null) {
    return {
      start: s.startDate != null ? startOfDay(s.startDate) : recurring ? monthStart : -Infinity,
      end: s.endDate != null ? nextDayStart(s.endDate) : null,
      custom: true,
    };
  }
  if (recurring) return { start: monthStart, end: new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime(), custom: false };
  return { start: -Infinity, end: null, custom: false };
}

export const inWindow = (ts: number, w: StreamWindow) => ts >= w.start && (w.end === null || ts < w.end);

export type Timeline = {
  /** Where "Today" sits between start and end, always within 0–1. */
  fraction: number;
  /** Whole days still to go, never negative. */
  daysLeft: number;
};

/** Null when the window has no real start and end to place "Today" between. */
export function timeline(w: StreamWindow, now: Date): Timeline | null {
  if (!Number.isFinite(w.start) || w.end === null) return null;
  const span = w.end - w.start;
  const t = now.getTime();
  const fraction = span <= 0 ? (t >= w.end ? 1 : 0) : Math.min(1, Math.max(0, (t - w.start) / span));
  return { fraction, daysLeft: Math.max(0, Math.ceil((w.end - t) / DAY_MS)) };
}

/** Net allocation moved into (+) or out of (−) a stream after its first receipt in the window. */
function transferredSince(streamId: number, txs: readonly StreamTxLike[], w: StreamWindow): number {
  const receipts = txs.filter((t) => t.type === 'income' && t.streamId === streamId && inWindow(t.timestamp, w));
  // creation order (id), not the editable timestamp: it is what decides which amount a receipt used
  const firstReceipt = Math.min(...receipts.map((t) => t.id ?? Infinity));
  let net = 0;
  for (const t of txs) {
    if (t.type !== 'transfer' || (t.id ?? 0) <= firstReceipt || !inWindow(t.timestamp, w)) continue;
    if (t.toStreamId === streamId) net += t.amount;
    else if (t.fromStreamId === streamId) net -= t.amount;
  }
  return net;
}

/**
 * How much of a stream's money has been spent. Money moves only through the normal income and
 * expense transactions — this reads the ones tagged with the stream, and subtracts friends'
 * repayments (`credits`) because the cash came back.
 */
export function streamProgress(
  stream: StreamState & { id: number },
  txs: readonly StreamTxLike[],
  now: Date,
  credits: readonly StreamCredit[] = [],
): StreamProgress {
  const w = streamWindow(stream, now);
  const recurring = stream.recurrence === 'recurring';

  let spent = 0;
  let received = 0;
  let receivedAt: number | null = null;
  for (const t of txs) {
    if (t.streamId !== stream.id || !inWindow(t.timestamp, w)) continue;
    if (t.type === 'expense') spent += t.amount;
    else if (t.type === 'income') {
      received += t.amount;
      receivedAt = receivedAt === null ? t.timestamp : Math.max(receivedAt, t.timestamp);
    }
  }
  for (const c of credits) if (inWindow(c.timestamp, w)) spent -= c.amount;
  // a one-time stream received before it was linked to transactions still shows its date
  if (receivedAt === null && !recurring) receivedAt = stream.lastReceivedAt;

  // Before any receipt, a source transfer already shows in `stream.amount`. Once money has arrived
  // the total comes from the receipts instead, so transfers made AFTER the first one are applied here
  // (earlier ones are already inside what was received).
  const total = received > 0 ? Math.max(0, received + transferredSince(stream.id, txs, w)) : stream.amount;
  return {
    spent,
    total,
    fraction: total > 0 ? Math.min(1, Math.max(0, spent / total)) : 0,
    over: spent > total,
    receivedAt,
    endDate: stream.endDate != null ? new Date(stream.endDate) : streamEndDate(stream, receivedAt, now),
  };
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "7 Dec", or "7 Dec 2027" when it isn't this year. */
export function formatShortDate(d: Date, now: Date): string {
  const base = `${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}
