import type { AddressRow } from "@/lib/supabase/addresses.types";
import type { DemandFilters } from "./demandFilters";

type DailyCount = Pick<AddressRow, "project" | "city" | "position" | "required_count"> & { address_id: string };

export function datedAddresses(addresses: AddressRow[], history: DailyCount[]) {
  const byAddress = new Map(history.map(row => [row.address_id, row]));
  return addresses.flatMap(address => {
    const row = byAddress.get(address.id);
    if (!row) return [];
    const { project, city, position, required_count } = row;
    return [{ ...address, project, city, position, required_count }];
  });
}

export function demandMapPoints(addresses: AddressRow[], filters: DemandFilters) {
  const query = filters.search.trim().toLowerCase();
  const points = new Map<string, { latitude: number; longitude: number; addresses: AddressRow[] }>();
  let missing = 0;

  for (const address of addresses) {
    if (address.archived_at || address.required_count <= 0) continue;
    if (filters.project && address.project !== filters.project) continue;
    if (filters.city && address.city !== filters.city) continue;
    if (filters.position && address.position !== filters.position) continue;
    if (query && ![address.project, address.city, address.position, address.full_address]
      .join(" ").toLowerCase().includes(query)) continue;

    const { latitude, longitude } = address;
    if (latitude == null || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
        longitude == null || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
      missing++;
      continue;
    }

    const key = `${latitude}:${longitude === 180 ? -180 : longitude}`;
    const point = points.get(key);
    if (point) point.addresses.push(address);
    else points.set(key, { latitude, longitude, addresses: [address] });
  }

  return { points: Array.from(points.values()), missing };
}
