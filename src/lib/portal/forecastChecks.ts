import { type Row, move } from "./forecast";
import days from "./calendar.json";
export const holiday = (d: string) => (days as Record<string, string>)[d];
export function nonWorking(d: string) {
  const event = holiday(d);
  return event
    ? event !== "Рабочая суббота"
    : [0, 6].includes(new Date(d).getUTCDay());
}
// Reliability bins use realized events from older working runs only.
export function calibrate(
  history: Row[],
  version: string,
  delta: number | null,
  issue: string,
) {
  if (!delta) return null;
  const events: number[] = [];
  const bucket = (v: number) => Math.sign(v) * Math.min(3, Math.abs(v));
  for (const r of history) {
    if (
      !r.issued ||
      r.version !== version ||
      r.verified !== true ||
      r.date >= issue ||
      r.forecast === null ||
      r.actual === null ||
      r.horizon !== 7
    )
      continue;
    const base = r.baseline;
    if (base == null || bucket(r.forecast - base) !== bucket(delta)) continue;
    events.push(Number(Math.sign(r.actual - base) === Math.sign(delta)));
  }
  if (events.length < 20) return null;
  let hits = 0,
    loss = 0;
  events.forEach((v, i) => {
    if (i >= 10) loss += ((hits + 1) / (i + 2) - v) ** 2;
    hits += v;
  });
  return {
    n: events.length,
    p: (100 * (hits + 1)) / (events.length + 2),
    brier: loss / (events.length - 10),
  };
}
export function quality(
  end: string,
  actual: (d: string) => number | null,
  active: (d: string) => number,
) {
  const issues: string[] = [];
  const days = Array.from({ length: 58 }, (_, i) => move(end, i - 57));
  const counts = days.map(actual);
  const addresses = days.map((d, i) => (counts[i] === null ? null : active(d)));
  for (let i = 28; i < days.length; i++) {
    const d = days[i];
    const n = counts[i],
      prev = counts[i - 1];
    if (n === null) {
      issues.push(d + " · нет подтверждённой выгрузки");
      continue;
    }
    if (prev !== null && prev >= 5 && n <= prev / 2)
      issues.push(d + " · спрос снизился минимум вдвое");
    for (const [label, values] of [
      ["спрос", counts],
      ["активные адреса", addresses],
    ] as const) {
      const xs = values
        .slice(i - 28, i)
        .filter((x): x is number => x !== null)
        .sort((a, b) => a - b);
      if (xs.length < 10) continue;
      const a = xs[Math.floor(xs.length * 0.25)],
        b = xs[Math.floor(xs.length * 0.75)],
        margin = 1.5 * (b - a);
      if (values[i]! < a - margin || values[i]! > b + margin)
        issues.push(
          d + " · " + label + " вне обычного диапазона (" + values[i] + ")",
        );
    }
  }
  return issues.reverse();
}
