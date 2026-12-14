import { createClient } from "@/lib/supabase/client";
import { readById } from "@/lib/supabase/readById";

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
  const history = readById(async (after, limit) => {
    let request = db
      .from("address_demand_history")
      .select(
        "id,address_id,demand_date,city,position,required_count,lavka_items,addresses!inner(full_address,district,schedule_type)",
      )
      .eq("project", project)
      .eq("addresses.project", project);
    if (date) request = request.eq("demand_date", date);
    if (after) request = request.gt("id", after);
    const { data, error } = await request.order("id").limit(limit).abortSignal(signal);
    if (error) throw error;
    return data;
  }, signal);
  const manual = readById(async (after, limit) => {
    let request = db.from("addresses")
      .select("id,city,position,full_address,district,required_count,created_at,schedule_type,address_demand_history(address_id)")
      .eq("project", project)
      .eq("source", "manual")
      .is("archived_at", null)
      .gt("required_count", 0);
    if (after) request = request.gt("id", after);
    const { data, error } = await request.order("id").limit(limit).abortSignal(signal);
    if (error) throw error;
    return data;
  }, signal);
  const [records, cards] = await Promise.all([history, manual]);
  // Keep the original day/address order for the charts and CSV export.
  records.sort((a,b) => a.demand_date.localeCompare(b.demand_date) || a.address_id.localeCompare(b.address_id));
  for (const r of records) {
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
  // A manually created card is one current observation, never a fabricated LPD.
  for (const a of cards) {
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
