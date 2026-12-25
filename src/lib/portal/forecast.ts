export type Point = [number, string, string, string, string, string, string];
export type Run = [number, string, string, string, string];
export type Fact = [number, string, number];
export type Pred = [number, string, number, number, string, number[] | null];
export type Data = {
  confirmed?: [string, string, string, number][];
  canConfirm?: boolean;
  runs: Run[];
  points: Point[];
  facts: Fact[];
  pred: Pred[];
};
export type Row = {
  verified?: boolean;
  version?: string;
  baseline?: number | null;
  paired?: [number, number] | null;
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
  const runs = new Map(data.runs.map((r) => [r[0], r]));
  const checks = new Map<string, number>();
  for (const [city, d, time] of data.confirmed ?? []) {
    const key = city + d;
    checks.set(key, Math.min(checks.get(key) ?? Infinity, Date.parse(time)));
  }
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
    const certified = (d: string, at = Infinity) =>
      cs.length > 0 &&
      cs.every((c) => checks.has(c + d) && checks.get(c + d)! <= at);
    const observed = (d: string) =>
      cs.length && cs.every((c) => recorded.has(c + d) || checks.has(c + d))
        ? points.reduce((s, [k]) => s + (facts.get(k)?.get(d) ?? 0), 0)
        : null;
    const actual = (d: string) => (certified(d) ? observed(d) : null);
    const raw = (date: string, lag = 0): Row => {
      const id = lag ? ids.get(date + move(date, -lag)) : run[0];
      let forecast: number | null = null,
        issued = "";
      const present = new Set<string>();
      if (id)
        for (const [k, c] of points) {
          const p = predictions.get(k)?.get(date + id);
          if (!p) continue;
          present.add(c);
          issued = p[4];
          forecast = (forecast ?? 0) + p[2];
        }
      if (present.size !== cs.length) {
        forecast = null;
        issued = "";
      }
      const source = id ? runs.get(id) : undefined;
      const total = observed(date);
      const verified = certified(date);
      return {
        date,
        actual: verified || total ? total : null,
        verified,
        version: source?.[4],
        baseline:
          source &&
          source[1] === source[2] &&
          certified(source[1], Date.parse(source[3]))
            ? actual(source[1])
            : null,
        forecast,
        low: null,
        high: null,
        issued,
        horizon: issued ? diff(date, issued) : null,
      };
    };
    const row = (date: string, lag = 0): Row => {
      const r = raw(date, lag);
      const source =
        r.issued && runs.get(lag ? (ids.get(date + r.issued) ?? -1) : run[0]);
      if (!source || r.forecast === null || !r.horizon) return r;
      const at = Date.parse(source[3]);
      const errors: number[] = [];
      for (let i = 1; i <= 90; i++) {
        const d = move(r.issued, -i);
        if (!certified(d, at)) continue;
        const old = raw(d, r.horizon);
        if (
          old.version === r.version &&
          old.actual !== null &&
          old.forecast !== null
        )
          errors.push(Math.abs(old.actual - old.forecast));
      }
      const rank = Math.ceil(((errors.length + 1) * level) / 100);
      const radius = errors.sort((a, b) => a - b)[rank - 1];
      if (errors.length < 20 || radius === undefined)
        return { ...r, low: null, high: null };
      return {
        ...r,
        low: Math.max(0, r.forecast - radius),
        high: r.forecast + radius,
      };
    };
    return { actual, observed, row, certified };
  };
}
export function metrics(rows: Row[], scale: number | null) {
  const errors: number[] = [],
    hits: number[] = [];
  let sum = 0;
  for (const r of rows) {
    if (r.verified === false || r.actual === null || r.forecast === null)
      continue;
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
    const overlap = items.filter(
      (i) => i.verified !== false && i.actual !== null && i.forecast !== null,
    );
    const paired: [number, number] | null = overlap.length
      ? [
          mean(overlap.map((i) => i.actual!))!,
          mean(overlap.map((i) => i.forecast!))!,
        ]
      : null;
    const avg = (k: "actual" | "forecast" | "low" | "high") =>
      mean(items.map((i) => i[k]).filter(valid));
    return {
      date,
      actual: avg("actual"),
      forecast: avg("forecast"),
      paired,
      verified: items.every((i) => i.actual === null || i.verified !== false),
      low: null,
      high: null,
      issued: items.every((i) => i.issued === items[0].issued)
        ? items[0].issued
        : "",
      horizon: null,
    };
  });
}
