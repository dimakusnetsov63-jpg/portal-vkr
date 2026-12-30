import { describe, expect, it } from "vitest";
import type { AddressRow } from "@/lib/supabase/addresses.types";
import { datedAddresses, demandMapPoints } from "./demandMapPoints";

const filters = { search: "", project: "", city: "", position: "" };
const address = (patch: Partial<AddressRow> = {}) => ({
  id: "1",
  project: "Яндекс Лавка",
  city: "Москва",
  position: "Курьер",
  full_address: "ул. Лесная, 1",
  required_count: 3,
  archived_at: null,
  latitude: 0,
  longitude: 0,
  ...patch,
} as AddressRow);

describe("demandMapPoints", () => {
  it("groups matching cards at the same coordinates and keeps zero coordinates", () => {
    const first = address();
    const second = address({ id: "2", required_count: 4 });
    expect(demandMapPoints([first, second], filters)).toEqual({
      points: [{ latitude: 0, longitude: 0, addresses: [first, second] }],
      missing: 0,
    });
  });

  it("counts only eligible cards with missing or invalid coordinates", () => {
    const rows = [
      address({ latitude: null }),
      address({ longitude: 181 }),
      address({ latitude: NaN }),
      address({ latitude: 91, required_count: 0 }),
      address({ latitude: 91, archived_at: "2026-01-01" }),
      address({ latitude: 91, project: "Другой проект" }),
      address({ latitude: 91, city: "Тула" }),
      address({ latitude: 91, position: "Сборщик" }),
      address({ latitude: 91, full_address: "ул. Садовая" }),
    ];
    expect(demandMapPoints(rows, {
      search: " ЛЕСНАЯ ", project: "Яндекс Лавка", city: "Москва", position: "Курьер",
    })).toEqual({ points: [], missing: 3 });
  });
});

describe("datedAddresses", () => {
  it("switches pins and counts without leaking current values into missing days", () => {
    const cards = [address({ required_count: 0 }), address({ id: "2", latitude: 55 })];
    const at = (id: string, required_count: number) => ({
      address_id: id, required_count, project: "Проект", city: "Москва", position: "КГЕ",
    });
    const first = datedAddresses(cards, [at("1", 7), at("2", 0), at("hidden", 9)]);
    const second = datedAddresses(cards, [at("2", 2)]);
    expect(demandMapPoints(first, { ...filters, project: "Проект" }).points)
      .toMatchObject([{ latitude: 0, addresses: [{ id: "1", required_count: 7 }] }]);
    expect(demandMapPoints(second, filters).points)
      .toMatchObject([{ latitude: 55, addresses: [{ id: "2", required_count: 2 }] }]);
    expect(datedAddresses(cards, [])).toEqual([]);
    expect(cards.map(card => card.required_count)).toEqual([0, 3]);
  });
});
