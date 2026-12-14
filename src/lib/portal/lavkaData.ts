import { createClient } from "@/lib/supabase/client";

export const project = "Яндекс Лавка";
export type Item = {
  key: string;
  schedule: string;
  district: string;
  area: string;
  metro: string;
  file?: string;
  line?: number;
};
export type Snapshot = {
  id: string;
  date: string;
  city: string;
  address: string;
  district: string;
  job: string;
  count: number;
  schedule: string;
  items: Item[];
};

export function itemsFrom(value: unknown): Item[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (x) =>
      x &&
      typeof x.key === "string" &&
      typeof x.schedule === "string" &&
      typeof x.district === "string" &&
      typeof x.area === "string" &&
      typeof x.metro === "string",
  );
}
export function areaFor(address: string, district: string) {
  return /Всеволожский район|область|обл\.|городской округ|муниципальный округ Московской/i.test(
    address + " " + district,
  )
    ? "oblast"
    : "city";
}
export async function snapshots(signal: AbortSignal, date?: string) {
  const db = createClient(),
    result: Snapshot[] = [];
  const seen = new Set<string>();
  const size = 500;
  for (let offset = 0; ; offset += size) {
    let request = db
      .from("address_demand_history")
      .select(
        "address_id,demand_date,city,position,required_count,lavka_items,addresses!inner(full_address,district,metro,schedule_type)",
      )
      .eq("project", project)
      .eq("addresses.project", project);
    if (date) request = request.eq("demand_date", date);
    const { data, error } = await request
      .order("demand_date")
      .order("address_id")
      .range(offset, offset + size - 1)
      .abortSignal(signal);
    if (error) throw error;
    for (const r of data) {
      const a = r.addresses;
      if (!a) continue;
      seen.add(r.address_id);
      const items = itemsFrom(r.lavka_items);
      result.push({
        id: r.address_id,
        date: r.demand_date,
        city: r.city,
        address: a.full_address,
        job: r.position,
        count: r.required_count,
        schedule: a.schedule_type || "",
        district: items[0]?.district || a.district || "Не определён",
        items,
      });
    }
    if (data.length < size) break;
  }
  // A manually created card is one current observation, never a fabricated LPD.
  for (let offset = 0; ; offset += size) {
    const { data, error } = await db
      .from("addresses")
      .select(
        "id,city,position,full_address,district,required_count,created_at,schedule_type,address_demand_history(address_id)",
      )
      .eq("project", project)
      .eq("source", "manual")
      .is("archived_at", null)
      .gt("required_count", 0)
      .order("id")
      .range(offset, offset + size - 1)
      .abortSignal(signal);
    if (error) throw error;
    for (const a of data) {
      if (seen.has(a.id) || a.address_demand_history.length) continue;
      const day = new Date(Date.parse(a.created_at) + 10800000)
        .toISOString()
        .slice(0, 10);
      if (date && day !== date) continue;
      result.push({
        id: a.id,
        date: day,
        city: a.city,
        address: a.full_address,
        job: a.position || "",
        count: a.required_count,
        schedule: a.schedule_type || "",
        district: a.district || "Не определён",
        items: [],
      });
    }
    if (data.length < size) break;
  }
  return result;
}
// The last Monday-only export was 23 November. From 24 November
// the source reports Tuesday through Monday, including across years.
export function periods(dates: string[]) {
  const buckets = new Map<string, string>();
  const day = 86_400_000;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  for (const date of dates) {
    if (date === "2026-11-23") {
      buckets.set(date, date);
      continue;
    }
    const t = Date.parse(date);
    const first = date >= "2026-11-24" ? 2 : 1;
    const start = t - ((new Date(t).getUTCDay() - first + 7) % 7) * day;
    buckets.set(iso(start), iso(start + 6 * day));
  }
  return [...buckets].sort(([a], [b]) => a.localeCompare(b));
}
