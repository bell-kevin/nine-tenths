/** "4:59 PM" today, "yesterday, 4:59 PM", and "Mon, Dec 28, 4:59 PM" before that. */
export function whenText(at: number, now = Date.now()): string {
  const time = new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days <= 0) return time;
  if (days === 1) return `yesterday, ${time}`;
  return `${new Date(at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
}

/** What a date and time box on a page understands, in the phone's own time. */
export function boxTime(at: number): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}

const HOUR = 3600_000;
const PARTS: [from: number, name: string, sofar: string][] = [
  [17, 'This evening', 'Earlier this evening'],
  [12, 'This afternoon', 'Earlier this afternoon'],
  [5, 'This morning', 'Earlier this morning'],
  [0, 'Overnight', 'Overnight'],
];

/**
 * Times to pick from with one tap, newest first. Each stands for the start of its
 * part of the day, so a price never looks fresher than it is.
 */
export function whenChoices(now = Date.now()): { name: string; at: number }[] {
  const starts = (hour: number, daysAgo = 0) => {
    const d = new Date(now);
    d.setDate(d.getDate() - daysAgo);
    return d.setHours(hour, 0, 0, 0);
  };
  const past = PARTS.map(([hour, name, sofar]) => ({ at: starts(hour), name, sofar })).filter((p) => p.at <= now);
  // The part of the day that has only just begun is all in the last hour or two.
  const today = past.filter((p, i) => i > 0 || now - p.at > 2 * HOUR).map((p) => ({ name: p === past[0] ? p.sofar : p.name, at: p.at }));
  return [{ name: 'In the last hour', at: now - HOUR }, ...today, { name: 'Yesterday', at: starts(5, 1) }];
}
