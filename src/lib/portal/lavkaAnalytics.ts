import { areaFor, type Item, type Snapshot } from "./lavkaData";

function districtLabel(value: string, area: string) {
  const name = value.trim().replace(/\s+/g, " ");
  if (area === "oblast") {
    return name.replace(
      /^(Ленинский|Одинцовский) городской округ$/i,
      "городской округ $1",
    );
  }
  return name.replace(/^район\s+|\s+район$/gi, "") || "Не определён";
}

export type Row = Item & {
  date: string;
  address: string;
  job: string;
  city: string;
};
export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/^район\s+|\s+район$/g, "")
    .trim();
export const percent = (v: number, n: number) =>
  n ? ((v * 100) / n).toFixed(1).replace(".", ",") + "%" : "—";
export function rankingTsv(
  districts: { name: string; value: number }[],
  denominator: number,
) {
  return districts
    .map(({ name, value }) =>
      [name.replace(/[\t\r\n]+/g, " "), percent(value, denominator)].join("\t"),
    )
    .join("\n");
}

export const unique = (rows: Row[]) =>
  new Set(rows.map((r) => r.key).filter(Boolean)).size;
export const addressCount = (rows: Row[]) =>
  new Set(rows.map((r) => r.address)).size;
export function schedule(r: Row) {
  const s = r.schedule.replace(/\s+/g, "").replace(/[|\\*-]/g, "/");
  return (
    ["2/2", "5/2", "6/1", "3/3", "4/2", "1/1"].find((x) => s.includes(x)) ||
    r.schedule ||
    "Не указан"
  );
}
export function expand(rows: Snapshot[]) {
  return rows.flatMap((r) => {
    const items = r.items.length
      ? r.items
      : r.count > 0
        ? [
            {
              key: "",
              metro: "",
              area: areaFor(r.address, r.district),
              district: r.district,
              schedule: r.schedule,
            },
          ]
        : [];
    return items.map((item) => ({
      ...item,
      district: districtLabel(item.district || r.district, item.area),
      city: r.city,
      date: r.date,
      address:
        "original" in item &&
        typeof item.original === "string" &&
        item.original.trim()
          ? item.original.trim()
          : r.address,
      job: r.job,
    }));
  });
}
export function groups(rows: Row[], field: (r: Row) => string, byKey: boolean) {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const key = field(r);
    const list = m.get(key) ?? [];
    list.push(r);
    m.set(key, list);
  }
  return [...m]
    .map(([name, data]) => {
      const keys = unique(data);
      return { name, data, keys, value: byKey ? keys : data.length };
    })
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "ru"));
}

export type Range = [string, string];

export function districtTrend(base: Row[], end: string, lag: number, byKey: boolean) {
  if (!end) return null;
  const dates = Array.from({ length: 8 }, (_, i) =>
    new Date(Date.parse(end) + (i - 7) * 86400000).toISOString().slice(0, 10),
  );
  const windowRows = inRange(base, [dates[0], end]);
  const recorded = new Set(windowRows.map(r => r.date));
  const items = groups(windowRows, r => r.district, byKey).map(({ name, data }) => {
    const counts = new Map(groups(data, r => r.date, byKey).map(g => [g.name, g.value]));
    const values = dates.map(d => recorded.has(d) ? counts.get(d) ?? 0 : null);
    const before = values[7 - lag];
    const current = values[7];
    const delta = before === null || current === null ? null : current - before;
    return { name, values, before, current, delta };
  });
  items.sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0));
  return { dates, items };
}

export function invalidRange([start, end]: Range) {
  return Boolean(start && end && start > end);
}

export function inRange(rows: Row[], [start, end]: Range) {
  return rows.filter(
    (r) => (!start || r.date >= start) && (!end || r.date <= end),
  );
}

export function comparePeriods(
  rows: Row[],
  weeks: string[][],
  [start, end]: Range,
) {
  return weeks.flatMap(([a, b]) => {
    const w: Range = [start && start > a ? start : a, end && end < b ? end : b];
    if (w[0] > w[1]) return [];
    const data = inRange(rows, w);
    if (!data.length) return [];
    return [
      {
        w,
        total: data.length,
        keys: unique(data),
        count: addressCount(data),
        share: percent(data.length, rows.length),
      },
    ];
  });
}
