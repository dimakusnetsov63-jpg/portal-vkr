"use client";

import { createContext, useContext } from "react";
import { validatedReads } from "@/lib/portal/validatedReads";
import { itemsFrom, type Snapshot } from "@/lib/portal/lavkaData";
import type { AddressRow } from "@/lib/supabase/addresses.types";
import { createClient } from "@/lib/supabase/client";

type City = Pick<AddressRow, "project" | "city">;
type Observation = Omit<Snapshot, "district" | "schedule" | "items"> & {
  district: string | null;
  schedule: string | null;
  items: unknown;
};

function request(scope: "registry" | "cities" | "lavka") {
  return async (day: string, known: string | undefined, signal: AbortSignal) => {
    const { data, error } = await createClient().rpc("portal_address_read_snapshot", {
      p_scope: scope,
      ...(day ? { p_day: day } : {}),
      ...(known ? { p_known: known } : {}),
    }).abortSignal(signal);
    if (error) throw error;
    return data as { version: string; rows: unknown[] | null };
  };
}

function decodeObservations(rows: unknown[]): Snapshot[] {
  return (rows as Observation[]).map(row => {
    const items = itemsFrom(row.items);
    return { ...row, items, schedule: row.schedule || "",
      district: items[0]?.district || row.district || "Не определён" };
  });
}

// Only owned by the mounted portal. No module-level row storage, localStorage or shared browser cache.
export function createAddressReads() {
  const registry = validatedReads(1, request("registry"), rows => rows as AddressRow[]);
  const cities = validatedReads(1, request("cities"), rows => rows as City[]);
  const history = validatedReads(1, request("lavka"), decodeObservations);
  const days = validatedReads(7, request("lavka"), decodeObservations);
  return {
    registry: (signal: AbortSignal) => registry.read("", signal),
    cities: (signal: AbortSignal) => cities.read("", signal),
    history: (signal: AbortSignal, day?: string) =>
      day ? days.read(day, signal) : history.read("", signal),
    clear() {
      for (const cache of [registry, cities, history, days]) cache.clear();
    },
  };
}

export const AddressReadsContext = createContext<ReturnType<typeof createAddressReads> | null>(null);

export function useAddressReads() {
  const reads = useContext(AddressReadsContext);
  if (!reads) throw new Error("Address reads require PortalProvider");
  return reads;
}
