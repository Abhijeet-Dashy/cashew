/** Human date helpers. `now` is injectable so tests don't depend on the clock. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const DAY_MS = 24 * 60 * 60 * 1000;

function dayDiff(ts: number, now: Date): number {
  return Math.round((startOfDay(now) - startOfDay(new Date(ts))) / DAY_MS);
}

export function formatTime(ts: number): string {
  const d = new Date(ts);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "Today", "Yesterday", or "Mon, 12 Mar" (adds the year if it isn't this year). */
export function formatDayLabel(ts: number, now: Date = new Date()): string {
  const diff = dayDiff(ts, now);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  const d = new Date(ts);
  const base = `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** "Today, 3:42 PM" */
export function formatWhen(ts: number, now: Date = new Date()): string {
  return `${formatDayLabel(ts, now)}, ${formatTime(ts)}`;
}

/** Key that groups timestamps falling on the same local calendar day. */
export function dayKey(ts: number): number {
  return startOfDay(new Date(ts));
}
