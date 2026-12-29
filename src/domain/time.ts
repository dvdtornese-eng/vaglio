import { WEEKDAYS } from './settings.ts';

const fmt = new Map<string, Intl.DateTimeFormat>();
function parts(at: Date, timeZone: string): { date: string; time: string; weekday: (typeof WEEKDAYS)[number] } {
  let f = fmt.get(timeZone);
  if (!f) fmt.set(timeZone, (f = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' })));
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: p.weekday!.slice(0, 2).toUpperCase() as (typeof WEEKDAYS)[number] };
}
export const localParts = parts;

/** Istante UTC di una data e ora locali, corretto anche nei cambi di ora legale. */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const wanted = Date.parse(`${date}T${time}:00Z`);
  let guess = wanted;
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(guess), timeZone);
    const diff = wanted - Date.parse(`${p.date}T${p.time}:00Z`);
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

export const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const weekdayOf = (date: string): (typeof WEEKDAYS)[number] => WEEKDAYS[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7]!;
export const minutesBetween = (a: string | Date, b: string | Date): number => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60_000);
