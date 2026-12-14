import { describe, expect, it } from "vitest";
import { periods, areaFor } from "./lavkaData";

describe("Lavka export calendar", () => {
  it("keeps historical ranges and the transition day separate", () => {
    expect(periods(["2026-11-23","2026-11-22","2026-11-24","2026-11-30"])).toEqual([
      ["2026-11-16", "2026-11-22"],
      ["2026-11-23", "2026-11-23"],
      ["2026-11-24", "2026-11-30"],
    ]);
  });
  it("groups sparse snapshots from Tuesday to Monday across years", () => {
    expect(periods(["2026-12-14","2026-12-08","2026-12-15","2027-01-04","2026-12-31"])).toEqual([
      ["2026-12-08", "2026-12-14"],
      ["2026-12-15", "2026-12-21"],
      ["2026-12-29", "2027-01-04"],
    ]);
  });
  it("distinguishes Leningrad region from city districts", () => {
    expect(areaFor("Кудрово", "Всеволожский район")).toBe("oblast");
    expect(areaFor("Санкт-Петербург", "Московский")).toBe("city");
  });
});
