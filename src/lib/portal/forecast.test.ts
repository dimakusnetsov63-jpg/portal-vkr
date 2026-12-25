import { it, expect } from "vitest";
import { type Data, prepare, metrics, aggregate, move } from "./forecast";
const d = "2026-12-31",
  t = move(d, 1);
const data: Data = {
  runs: [
    [2, t, d, "", "v"],
    [1, d, d, "", "v"],
  ],
  points: [
    [1, "Москва", "А", "city", "а", "б", "1"],
    [2, "Москва", "Б", "city", "с", "д", "2"],
  ],
  facts: [[1, t, 4]],
  pred: [
    [1, t, 3, 1, d, [0, 1, 5, 7]],
    [1, move(t, 1), 2, 2, t, null],
  ],
};
const { row } = prepare(data, data.runs[0], 80)(data.points);
it("keeps issued forecasts and gaps separate", () => {
  expect(row(t, 1)).toMatchObject({ forecast: 3, actual: 4, low: 1, high: 5 });
  expect(row(t, 7).forecast).toBeNull();
  expect(row(d).actual).toBeNull();
  expect(prepare(data, data.runs[1], 95)(data.points).row(t).high).toBe(7);
  expect(prepare(data, data.runs[0], 80)([data.points[1]]).actual(t)).toBe(0);
});
it("scores only matched dates and handles zero demand", () => {
  expect(metrics([row(d), row(t, 1)], 2)).toEqual([
    1, 75, 1, 1, 25, -25, 0.5, 100,
  ]);
  expect(metrics([{ ...row(t, 1), actual: 0 }], null)[1]).toBeNull();
  expect(aggregate([row(t, 1), row(move(t, 1))], "Месяц")[0].forecast).toBe(
    2.5,
  );
});
