/** Time-aware greeting: morning 5:00–11:59, afternoon 12:00–16:59, evening 17:00–4:59. */
export function greetingFor(hour: number): 'Good morning' | 'Good afternoon' | 'Good evening' {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export const greeting = (now: Date, name: string): string => `${greetingFor(now.getHours())}, ${name}`;
