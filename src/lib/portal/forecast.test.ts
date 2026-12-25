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
  confirmed: [["Москва", t, t, 2]],
  pred: [
    [1, t, 3, 1, d, [0, 1, 5, 7]],
    [1, move(t, 1), 2, 2, t, null],
  ],
};
const { row } = prepare(data, data.runs[0], 80)(data.points);
it("keeps issued forecasts and gaps separate", () => {
  expect(row(t, 1)).toMatchObject({
    forecast: 3,
    actual: 4,
    low: null,
    high: null,
  });
  expect(row(t, 7).forecast).toBeNull();
  expect(row(d).actual).toBeNull();
  expect(prepare(data, data.runs[1], 95)(data.points).row(t).high).toBeNull();
  expect(prepare(data, data.runs[0], 80)([data.points[1]]).actual(t)).toBe(0);
});
it("scores only matched dates and handles zero demand", () => {
  expect(metrics([row(d), row(t, 1)], 2)).toEqual([
    1,
    75,
    1,
    1,
    25,
    -25,
    0.5,
    null,
  ]);
  expect(metrics([{ ...row(t, 1), actual: 0 }], null)[1]).toBeNull();
  expect(aggregate([row(t, 1), row(move(t, 1))], "Месяц")[0].forecast).toBe(
    2.5,
  );
});
it("compares only matching days and excludes incomplete snapshots", () => {
  const a = { ...row(t, 1), forecast: null };
  const b = { ...row(t, 1), date: move(t, 1), actual: null };
  expect(aggregate([a, b], "Неделя")[0].paired).toBeNull();
  expect(aggregate([a, b, row(t, 1)], "Месяц")[0].paired).toEqual([4, 3]);
  const raw = prepare({ ...data, confirmed: [] }, data.runs[0], 80);
  expect(raw([data.points[1]]).row(t).actual).toBeNull();
  expect(metrics([raw(data.points).row(t, 1)], null)[0]).toBe(0);
  expect(
    prepare({ ...data, facts: [] }, data.runs[0], 80)(data.points).actual(t),
  ).toBe(0);
});
it("uses the exact prior issue for a future target", () => {
  const future = move(t, 2);
  const x: Data = {
    ...data,
    pred: [
      [1, future, 18, 1, d, null],
      [1, future, 30, 2, t, null],
    ],
  };
  const c = prepare(x, x.runs[0], 80)(x.points);
  expect(c.row(future, 3).forecast).toBe(18);
  expect(c.row(future).forecast).toBe(30);
  expect(c.row(future, 3).baseline).toBeNull();
});
it("uses only earlier confirmed errors from the same model for bands", () => {
  const x: Data = {
    points: data.points,
    facts: [],
    runs: [],
    pred: [],
    confirmed: [],
  };
  for (let i = 0; i < 23; i++) {
    const date = move(d, i),
      target = move(date, 1);
    x.runs.unshift([i + 1, date, date, date, "v"]);
    x.facts.push([1, target, 10]);
    x.confirmed!.push(["Москва", target, target, i + 1]);
    x.pred.push([1, target, 12, i + 1, date, null]);
  }
  expect(prepare(x, x.runs[0], 80)(x.points).row(move(d, 23)).low).toBe(10);
  x.runs[0][4] = "new";
  expect(prepare(x, x.runs[0], 80)(x.points).row(move(d, 23)).low).toBeNull();
});
