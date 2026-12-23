import { it, expect } from "vitest";
import { periods } from "./lavkaData";
import {
  expand,
  groups,
  unique,
  addressCount,
  schedule,
  inRange,
  invalidRange,
  comparePeriods,
  percent,
  rankingTsv,
  districtTrend,
} from "./lavkaAnalytics";

it("копирует рейтинг в два столбца с долями от заданного итога", () => {
  expect(rankingTsv([
    { name: "Южный\tокруг", value: 2 },
    { name: "Арбат", value: 1 },
  ], 6)).toBe("Южный округ\t33,3%\nАрбат\t16,7%");
  expect(rankingTsv([], 0)).toBe("");
});

const item = {
  key: "LPD-1",
  area: "city",
  district: "Центральный район",
  schedule: "5|2",
  metro: "",
  original: "А, 1",
};
const rows = expand(
  ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"].map((date, i) => ({
    id: String(i),
    date,
    city: "Санкт-Петербург",
    district: "Центральный",
    job: "Кладовщик",
    address: "Карточка " + i,
    count: 2,
    schedule: "",
    items: i === 3 ? [] : [item],
  })),
);
it("сравнивает одинаковые дни недели, отличает пропуск от нуля", () => {
  const end = "2026-12-21";
  const data = [rows[0], { ...rows[0], date: end, district: "Другой" }];
  const result = districtTrend(data, end, 7, false)!;
  expect(result.items.map(r => r.delta).sort()).toEqual([-1, 1]);
  expect(result.items[0].values[1]).toBeNull();
  expect(districtTrend(data, end, 1, false)?.items[0].delta).toBeNull();
  expect(districtTrend([], "", 7, false)).toBeNull();
});
it("считает уникальные LPD внутри каждого дня", () => {
  const data = [rows[0], rows[1], rows[1]];
  expect(districtTrend(data, rows[1].date, 1, true)?.items[0].delta).toBe(0);
  expect(districtTrend(data, rows[1].date, 1, false)?.items[0].delta).toBe(1);
});
it("includes both boundaries and allows one or no limits", () => {
  expect(inRange(rows, [rows[1].date, rows[2].date])).toEqual(rows.slice(1, 3));
  expect(inRange(rows, ["", rows[0].date])).toEqual([rows[0]]);
  expect(inRange(rows, [rows[1].date, ""])).toHaveLength(3);
  expect(inRange(rows, ["", ""])).toEqual(rows);
  expect(inRange(rows, [rows[1].date, rows[1].date])).toEqual([rows[1]]);
});
it("handles invalid and empty selections", () => {
  expect(invalidRange([rows[1].date, rows[0].date])).toBe(true);
  expect(inRange(rows, ["2026-12-19", ""])).toEqual([]);
  expect(percent(0, 0)).toBe("—");
});
it("counts distinct IDs and source addresses across days with manual fallback", () => {
  expect(unique(rows)).toBe(1);
  expect(addressCount(rows)).toBe(2);
  expect(groups(rows, (r) => r.district, false)[0].value).toBe(4);
  expect(groups(rows, schedule, true)[0]).toMatchObject({
    name: "5/2",
    value: 1,
  });
  expect(rows[3].address).toBe("Карточка 3");
});
it("clips comparison weeks to the active selection and uses selected mentions", () => {
  const selected = rows.slice(0, 3);
  const stats = comparePeriods(selected, periods(rows.map((r) => r.date)), [
    rows[0].date,
    rows[2].date,
  ]);
  expect(stats).toEqual([
    {
      w: [rows[0].date, rows[0].date],
      total: 1,
      count: 1,
      keys: 1,
      share: "33,3%",
    },
    {
      w: [rows[1].date, rows[2].date],
      total: 2,
      count: 1,
      keys: 1,
      share: "66,7%",
    },
  ]);
});
