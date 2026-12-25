export type Point = [number, string, string, string, string, string, string];
export type Run = [number, string, string, string, string];
export type Fact = [number, string, number];
export type Pred = [number, string, number, number, string, number[] | null];
export type Data = {
  runs: Run[];
  points: Point[];
  facts: Fact[];
  pred: Pred[];
};
export type Row = {
  date: string;
  actual: number | null;
  forecast: number | null;
  low: number | null;
  high: number | null;
  issued: string;
  horizon: number | null;
};
export const move = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
export const diff = (a: string, b: string) =>
  (Date.parse(a) - Date.parse(b)) / 86400000;
export const mean = (nums: number[]) =>
  nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
export const valid = (x: number | null): x is number => x != null;
export const change = (x: number | null, b: number | null) =>
  x === null || !b ? null : (100 * (x - b)) / b;
export function prepare(data: Data, run: Run, level: number) {
  const cities = new Map(data.points.map(([k, c]) => [k, c]));
  const recorded = new Set<string>(),
    facts = new Map<number, Map<string, number>>();
  for (const [k, d, v] of data.facts ?? []) {
    recorded.add(cities.get(k) + d);
    if (!facts.has(k)) facts.set(k, new Map());
    facts.get(k)!.set(d, v);
  }
  const predictions = new Map<number, Map<string, Pred>>();
  const ids = new Map<string, number>();
  for (const p of data.pred ?? []) {
    const [k, d, , id, issued] = p;
    const key = d + issued;
    if (!predictions.has(k)) predictions.set(k, new Map());
    predictions.get(k)!.set(d + id, p);
    ids.set(key, Math.max(id, ids.get(key) ?? 0));
  }
  return (points: Point[]) => {
    const cs = [...new Set(points.map((p) => p[1]))];
    const actual = (d: string) =>
      cs.length && cs.every((c) => recorded.has(c + d))
        ? points.reduce((s, [k]) => s + (facts.get(k)?.get(d) ?? 0), 0)
        : null;
    const row = (date: string, lag = 0): Row => {
      const id = lag ? ids.get(date + move(date, -lag)) : run[0];
      let forecast: number | null = null,
        low = 0,
        high = 0,
        interval = true,
        issued = "";
      const present = new Set<string>();
      if (id)
        for (const [k, c] of points) {
          const p = predictions.get(k)?.get(date + id);
          if (!p) continue;
          present.add(c);
          issued = p[4];
          forecast = (forecast ?? 0) + p[2];
          if (!p[5]) interval = false;
          else {
            low += p[5][level === 80 ? 1 : 0];
            high += p[5][level === 80 ? 2 : 3];
          }
        }
      if (present.size !== cs.length) {
        forecast = null;
        issued = "";
      }
      return {
        date,
        actual: actual(date),
        forecast,
        low: forecast !== null && interval ? low : null,
        high: forecast !== null && interval ? high : null,
        issued,
        horizon: issued ? diff(date, issued) : null,
      };
    };
    return { actual, row };
  };
}
export function metrics(rows: Row[], scale: number | null) {
  const errors: number[] = [],
    hits: number[] = [];
  let sum = 0;
  for (const r of rows) {
    if (r.actual === null || r.forecast === null) continue;
    errors.push(r.forecast - r.actual);
    sum += r.actual;
    if (r.low !== null && r.high !== null)
      hits.push(+(r.actual >= r.low && r.actual <= r.high));
  }
  const mae = mean(errors.map(Math.abs)),
    mse = mean(errors.map((x) => x * x));
  const wape = sum
    ? (100 * errors.reduce((a, x) => a + Math.abs(x), 0)) / sum
    : null;
  return [
    errors.length,
    wape === null ? null : Math.max(0, 100 - wape),
    mae,
    mse === null ? null : Math.sqrt(mse),
    wape,
    sum ? (100 * errors.reduce((a, b) => a + b, 0)) / sum : null,
    scale && mae !== null ? mae / scale : null,
    hits.length ? 100 * mean(hits)! : null,
  ];
}
export function aggregate(rows: Row[], unit: string) {
  if (unit === "День") return rows;
  const buckets = new Map<string, Row[]>();
  for (const r of rows) {
    const d =
      unit === "Месяц"
        ? r.date.slice(0, 7) + "-01"
        : move(r.date, -((new Date(r.date).getUTCDay() + 6) % 7));
    if (!buckets.has(d)) buckets.set(d, []);
    buckets.get(d)!.push(r);
  }
  return [...buckets].map(([date, items]) => {
    const avg = (k: "actual" | "forecast" | "low" | "high") =>
      mean(items.map((i) => i[k]).filter(valid));
    return {
      date,
      actual: avg("actual"),
      forecast: avg("forecast"),
      low: avg("low"),
      high: avg("high"),
      issued: items.every((i) => i.issued === items[0].issued)
        ? items[0].issued
        : "",
      horizon: null,
    };
  });
}
