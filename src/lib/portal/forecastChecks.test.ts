import { it, expect } from "vitest";
import { locationFor } from "./forecastGeo";
import { calibrate, nonWorking, quality } from "./forecastChecks";
import { move } from "./forecast";
it("resolves city and region names independently", () => {
  expect(locationFor("Москва", "район Марьино", "city")).toEqual([
    "ЮВАО",
    "Марьино",
  ]);
  expect(locationFor("Москва", "Хорошевский район", "city")[0]).toBe("САО");
  expect(locationFor("Москва", "Красносельский", "city")[0]).toBe("ЦАО");
  expect(
    locationFor("Санкт-Петербург", "Красносельский район", "city")[0],
  ).toBe("Красносельский район");
  expect(locationFor("Москва", "городской округ Балашиха", "region")[0]).toBe(
    "городской округ Балашиха",
  );
  expect(locationFor("Москва", "Не определён", "city")[0]).toBe(
    "Требует привязки",
  );
});
it("respects holidays and working Saturday", () => {
  expect(nonWorking("2027-02-20")).toBe(false);
  expect(nonWorking("2027-02-22")).toBe(true);
  expect(nonWorking("2026-12-31")).toBe(true);
});
it("does not calibrate on future or missing dates", () => {
  const end = "2027-03-01";
  const rows = Array.from({ length: 21 }, (_, i) => ({
    date: move(end, i - 20),
    issued: move(end, i - 27),
    version: "v",
    baseline: 3,
    verified: true,
    forecast: 4,
    actual: i % 2 ? 4 : 3,
    horizon: 7,
    low: 1,
    high: 5,
  }));
  expect(calibrate(rows, "v", 1, end)?.p).toBe(50);
  expect(calibrate(rows.slice(1), "v", 1, end)).toBeNull();
  expect(calibrate(rows, "other", 1, end)).toBeNull();
  expect(
    calibrate(
      rows.map((r) => ({ ...r, baseline: null })),
      "v",
      1,
      end,
    ),
  ).toBeNull();
  expect(calibrate(rows, "v", -1, end)).toBeNull();
});
it("flags missing dates and sudden drops separately", () => {
  const alerts = quality(
    "2026-12-25",
    (d) => (d === "2026-12-25" ? null : d === "2026-12-24" ? 1 : 20),
    () => 3,
  );
  expect(alerts.some((s) => s.includes("вдвое"))).toBe(true);
  expect(alerts.filter((s) => s.includes("нет подтверждённой"))).toHaveLength(
    1,
  );
});
