import { useEffect, useState, useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { checkLavkaFile } from "@/lib/portal/checkLavkaFile";
import { snapshots } from "@/lib/portal/lavkaData";
import {
  type Data,
  type Point,
  aggregate,
  prepare,
  mean,
  valid,
  metrics,
  change,
  move,
  diff,
} from "@/lib/portal/forecast";
import { ForecastChart, excel, fmt, stamp } from "./ForecastChart";
import { locationFor } from "@/lib/portal/forecastGeo";
import { calibrate, quality } from "@/lib/portal/forecastChecks";
import css from "./Forecast.module.css";
import style from "./LavkaMap.module.css";
const leads = [1, 3, 7, 14, 30];
const labels = ["Регион", "Город", "Округ", "Район", "Адрес", "Должность"];
function tags(p: Point) {
  const [, city, district, area, address, job] = p;
  return [
    city === "Москва" ? "Москва и МО" : "Санкт-Петербург и ЛО",
    city,
    locationFor(city, district, area)[0],
    district,
    address,
    job || "Не указана",
  ];
}
function group(points: Point[], key: (p: Point) => string) {
  const map = new Map<string, Point[]>();
  for (const p of points) {
    const name = key(p);
    if (!map.has(name)) map.set(name, []);
    map.get(name)!.push(p);
  }
  return [...map];
}
const pct = (v: number | null) => (v === null ? "—" : fmt(v) + "%");
const seq = (n: number, d: string) =>
  Array.from({ length: n }, (_, i) => move(d, i + 1 - n));
export default function Forecast() {
  const [archive, A] = useState(0),
    [lag, L] = useState(7),
    [mode, M] = useState("Актуальный");
  const [result, R] = useState<{ key: string; data?: Data }>();
  const key = archive + "-" + lag;
  const [retry, refresh] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    let pending = false;
    async function load() {
      if (pending || ctrl.signal.aborted) return;
      pending = true;
      try {
        const { data, error } = await createClient()
          .rpc("lavka_forecast_data", {
            archive: archive || undefined,
            lead_days: lag,
          })
          .abortSignal(ctrl.signal);
        if (ctrl.signal.aborted) return;
        if (error || !data) throw Error();
        setFailed(false);
        R({ key, data: data as unknown as Data });
      } catch {
        if (!ctrl.signal.aborted) {
          setFailed(true);
          R(old => old?.key === key ? old : { key });
        }
      } finally { pending = false; }
    }
    void load();
    const visible = () => { if (!document.hidden && !archive) void load(); };
    const timer = window.setInterval(visible, 60000);
    document.addEventListener("visibilitychange", visible);
    return () => {
      ctrl.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [archive, lag, key, retry]);
  const data = useMemo(() => {
    if (result?.key !== key || !result.data?.points)
      return result?.key === key ? result?.data : undefined;
    const points = result.data.points.map((p): Point => {
      const copy: Point = [...p];
      copy[2] = locationFor(p[1], p[2], p[3])[1];
      return copy;
    });
    return { ...result.data, points };
  }, [key, result]);
  return (
    <div className={style.page}>
      <section>
        <h2>Прогнозирование потребности</h2>
        <div className={css.tools}>
          <b>Яндекс Лавка</b>
          <button onClick={() => refresh(n => n + 1)}>Обновить данные</button>
          {["Актуальный", "Архив", "Фиксированный горизонт"].map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => {
                M(m);
                A(m === "Архив" ? (data?.runs?.[0]?.[0] ?? 0) : 0);
              }}
            >
              {m}
            </button>
          ))}
          {mode === "Архив" && (
            <select
              aria-label="Выпуск"
              value={archive}
              onChange={(e) => A(+e.target.value)}
            >
              {data?.runs?.map(([id, , , created]) => (
                <option key={id} value={id}>
                  {new Date(created).toLocaleString("ru-RU", {
                    timeZone: "Europe/Moscow",
                  })}{" "}
                  МСК
                </option>
              ))}
            </select>
          )}
          <label>
            До факта{" "}
            <select value={lag} onChange={(e) => L(+e.target.value)}>
              {leads.map((d) => (
                <option key={d} value={d}>
                  {d} д.
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>
      {result?.key !== key ? (
        <p role="status">Загружаем прогноз…</p>
      ) : !data ? (
        <p role="alert">
          Не удалось загрузить прогноз. Проверьте подключение и доступ.
        </p>
      ) : !data.points?.length ? (
        <p>Нет доступных выгрузок Лавки или нет прав на данные.</p>
      ) : null}
      {failed && data && <p role="alert">Обновить данные не удалось. Показан предыдущий выпуск.</p>}
      <Report data={data} archive={archive} lag={lag} mode={mode} />
    </div>
  );
}
function VerifyDay({
  batch,
  cutoff,
  today,
}: {
  batch: number;
  cutoff: string;
  today: string;
}) {
  const [message, setMessage] = useState("");
  const [busy, checking] = useState(false);
  const [town, city] = useState("Москва");
  const [date, choose] = useState(cutoff);
  const [total, count] = useState("");
  function reset() { count(""); setMessage(""); }
  return (
    <form
      className={css.tools}
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const town = String(form.get("town")),
          d = String(form.get("date")),
          control_total = Number(form.get("total"));
        if (
          !window.confirm(
            `Подтверждаете полную выгрузку за ${stamp(d)} для города ${town}, включая область? Уникальных LPD — ${control_total}.`,
          )
        )
          return;
        const { error, data } = await createClient().rpc(
          "lavka_confirm_total",
          { batch, town, d, control_total },
        );
        if (data && !error) window.location.reload();
        else
          setMessage(
            "Сверка не прошла. Проверьте число уникальных LPD, дату, права и актуальность выпуска.",
          );
      }}
    >
      <b>Сверка с полной выгрузкой заказчика</b>
      <select name="town" aria-label="Город и область" disabled={busy} value={town} onChange={e => { city(e.target.value); reset(); }}>
        <option>Москва</option>
        <option>Санкт-Петербург</option>
      </select>
      <input
        required
        name="date"
        type="date"
        aria-label="Дата выгрузки"
        disabled={busy}
        value={date}
        onChange={e => { choose(e.target.value); reset(); }}
        min={move(today, -365)}
        max={today}
      />
      <label>Сверить LPD с исходным Excel
        <input type="file" accept=".xlsx" disabled={busy || !date} onChange={async e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          reset();
          checking(true);
          try {
            const { default: ExcelJS } = await import("exceljs");
            const book = new ExcelJS.Workbook();
            await book.xlsx.load(await file.arrayBuffer());
            const rows = await snapshots(new AbortController().signal, date);
            const keys = rows.filter(r => r.city === town && r.date === date).flatMap(r => r.items.map(i => i.key));
            const n = checkLavkaFile(book, file.name, date, town, keys);
            count(String(n));
            setMessage("Состав LPD совпал. Проверьте год и полноту исходного файла перед подтверждением.");
          } catch (err) {
            setMessage(err instanceof Error ? err.message : "Ошибка сверки файла.");
          } finally { checking(false); }
        }}/>
      </label>
      <input
        required
        disabled={busy}
        value={total}
        onChange={e => { count(e.target.value); setMessage(""); }}
        name="total"
        type="number"
        min={0}
        step={1}
        placeholder="Уникальных LPD"
        aria-label="Уникальных LPD в полном файле"
      />
      <button disabled={busy}>{busy ? "Сверяем…" : "Сверить и подтвердить"}</button>
      <span role="status">{message}</span>
    </form>
  );
}
function Report({
  data,
  archive,
  lag,
  mode,
}: {
  data?: Data;
  archive: number;
  lag: number;
  mode: string;
}) {
  const [filters, F] = useState<string[][]>(labels.map(() => []));
  const [history, B] = useState(30),
    [future, N] = useState(14),
    [unit, U] = useState("День"),
    [level, I] = useState(80);
  const [query, Q] = useState(""),
    [sort, S] = useState(4),
    [sign, D] = useState(-1),
    [floor, T] = useState(0),
    [expanded, E] = useState("");
  const [period, W] = useState(30),
    [from, From] = useState(""),
    [to, To] = useState("");
  const [today] = useState(() =>
    new Date(Date.now() + 10800000).toISOString().slice(0, 10),
  );
  const latestRun = data?.runs?.[0]?.[0];
  const [files, setFiles] = useState<
    [string, string, string, number][] | null
  >();
  useEffect(() => {
    const ctrl = new AbortController();
    createClient()
      .rpc("lavka_file_checks", {})
      .abortSignal(ctrl.signal)
      .then(({ data, error }) => {
        if (!ctrl.signal.aborted)
          setFiles(
            error
              ? null
              : (data as unknown as [string, string, string, number][]),
          );
      });
    return () => ctrl.abort();
  }, [latestRun]);
  const run = data?.runs?.find((r) => r[0] === archive) ?? data?.runs?.[0];
  const calculator = useMemo(
    () => (data?.points?.length && run ? prepare(data, run, level) : null),
    [data, run, level],
  );
  if (!calculator || !run || !data) return null;
  const build = calculator;
  const [, issue, cutoff, , version] = run;
  const options: string[][] = [];
  let points = data.points;
  labels.forEach((_, i) => {
    options.push(
      [...new Set(points.map((p) => tags(p)[i]))].sort((a, b) =>
        a.localeCompare(b, "ru"),
      ),
    );
    if (filters[i].length)
      points = points.filter((p) => filters[i].includes(tags(p)[i]));
  });
  function select(i: number, v: string[]) {
    F(filters.map((f, j) => (j < i ? f : j === i ? v : [])));
    E("");
  }
  const cal = build(points);
  const issues = quality(
    issue,
    cal.actual,
    (d) =>
      new Set(points.filter((p) => build([p]).actual(d)).map((p) => p[6])).size,
  );
  const warnings = files?.filter(
    (f) => !filters[1].length || filters[1].includes(f[1]),
  );
  const unassigned = points.filter(
    (p) => tags(p)[2] === "Требует привязки",
  ).length;
  const chart = seq(history + future, move(issue, future)).map((d) =>
    cal.row(
      d,
      mode === "Архив"
        ? 0
        : mode === "Фиксированный горизонт" || d <= issue
          ? lag
          : 0,
    ),
  );
  const days = seq(30, cutoff).map(cal.actual).filter(valid);
  const active = points.filter((p) => build([p]).observed(cutoff));
  const current = cutoff === issue ? cal.actual(issue) : null;
  const received = cal.row(cutoff).actual;
  const forecast = (n: number) => cal.row(move(issue, n)).forecast;
  const next = forecast(7);
  const last = data.runs[0][1];
  const end = to || last,
    start = from || move(end, 1 - period);
  const assessment = seq(90, last).filter((d) => d >= start && d <= end);
  const scale = mean(
    seq(90, move(start, -1)).flatMap((d) => {
      const a = cal.actual(d),
        b = cal.actual(move(d, -7));
      return a !== null && b !== null ? [Math.abs(a - b)] : [];
    }),
  );
  const scores = leads.map((h) => [
    h,
    ...metrics(
      assessment.map((d) => cal.row(d, h)),
      scale,
    ),
  ]);
  const accuracy = scores.find((s) => s[0] === lag)![2];
  function describe([name, ps]: [string, Point[]]) {
    const sub = build(ps);
    const now = cutoff === issue ? sub.actual(issue) : null,
      h = leads.map((n) => sub.row(move(issue, n))),
      week = h[2];
    const delta =
      now === null || week.forecast === null ? null : week.forecast - now;
    const acc = metrics(
      assessment.map((d) => sub.row(d, 7)),
      null,
    )[1];
    const values = [
      sub.row(cutoff).actual,
      ...h.map((r) => r.forecast),
      delta,
      change(week.forecast, now),
      week.low,
      week.high,
      acc,
      new Set(ps.filter((p) => build([p]).observed(cutoff)).map((p) => p[6]))
        .size,
    ];
    const probability =
      mode === "Архив" || cutoff !== issue || week.baseline == null
        ? null
        : calibrate(
            seq(90, issue).map((d) => sub.row(d, 7)),
            version,
            delta,
            issue,
          );
    return { name, ps, values, delta, probability };
  }
  const districts = group(points, (p) => p[1] + " · " + p[2]).map(describe);
  const ranked = districts
    .filter((g) => g.delta !== null)
    .sort((a, b) => b.delta! - a.delta!);
  const up = ranked.filter((g) => g.delta! > 0),
    down = ranked.filter((g) => g.delta! < 0).reverse();
  const list = districts
    .filter(
      (g) =>
        g.name.toLowerCase().includes(query.toLowerCase()) &&
        (!floor || Math.abs(g.delta ?? 0) >= floor),
    )
    .sort(
      (a, b) =>
        sign *
        (sort === 0
          ? a.name.localeCompare(b.name, "ru")
          : (a.values[sort - 1] ?? -Infinity) -
            (b.values[sort - 1] ?? -Infinity)),
    );
  const headers = [
    "Территория",
    "Получено " + stamp(cutoff),
    "+1",
    "+3",
    "+7",
    "+14",
    "+30",
    "Δ 7 д.",
    "Δ %",
    "Низ 7 д.",
    "Верх 7 д.",
    "Точность 7 д. %",
    "Активные адреса",
  ];
  const max = chart
    .filter((r) => r.date > issue)
    .map((r) => r.forecast)
    .filter(valid);
  const cards = [
    [
      (cal.certified(cutoff) ? "Факт" : "Получено") + " · " + stamp(cutoff),
      fmt(received),
    ],
    ["+1 день", fmt(forecast(1))],
    ["+7 дней", fmt(next)],
    ["+14 дней", fmt(forecast(14))],
    ["Изменение за 7 д.", pct(change(next, current))],
    ["Среднее · 30 д.", fmt(mean(days))],
    ["Пик прогноза", fmt(max.length ? Math.max(...max) : null)],
    ["Точность · " + lag + " д.", pct(accuracy)],
    ["Активные адреса", new Set(active.map((p) => p[6])).size],
    ["Районы роста", ranked.length ? up.length : "—"],
  ];
  function focus(ps: Point[]) {
    F([
      [...new Set(ps.map((p) => tags(p)[0]))],
      [ps[0][1]],
      [],
      [ps[0][2]],
      ps.length === 1 ? [ps[0][4]] : [],
      [],
    ]);
    document
      .getElementById("forecast-plot")
      ?.scrollIntoView({ block: "center" });
  }
  function render(g: ReturnType<typeof describe>, child = false) {
    return (
      <tr key={(child ? "a" : "d") + g.name}>
        <td>
          {!child && (
            <button
              aria-label={"Адреса " + g.name}
              onClick={() => E(expanded === g.name ? "" : g.name)}
            >
              {expanded === g.name ? "−" : "+"}
            </button>
          )}{" "}
          <button onClick={() => focus(g.ps)}>{g.name}</button>
        </td>
        {g.values.map((v, i) => (
          <td
            key={i}
            style={{
              color:
                [6, 7].includes(i) && v
                  ? v > 0
                    ? "#04734e"
                    : "#b62436"
                  : undefined,
            }}
          >
            {fmt(v)}
          </td>
        ))}
      </tr>
    );
  }
  return (
    <>
      <section>
        <div className={css.tools}>
          {labels.map((label, i) => (
            <details key={label} className={css.filter}>
              <summary>
                {label} · {filters[i].length || "Все"}
              </summary>
              <div>
                <button onClick={() => select(i, [])}>Все</button>
                {options[i].map((v) => (
                  <label key={v}>
                    <input
                      type="checkbox"
                      checked={filters[i].includes(v)}
                      onChange={(e) =>
                        select(
                          i,
                          e.target.checked
                            ? [...filters[i], v]
                            : filters[i].filter((x) => x !== v),
                        )
                      }
                    />
                    {v}
                  </label>
                ))}
              </div>
            </details>
          ))}
          <button onClick={() => select(0, [])}>Сбросить выбор</button>
        </div>
        <div className={css.tools}>
          <label>
            История{" "}
            <select value={history} onChange={(e) => B(+e.target.value)}>
              {[7, 14, 30, 60, 90, 180, 365].map((n) => (
                <option key={n} value={n}>
                  {n} д.
                </option>
              ))}
            </select>
          </label>
          <label>
            Вперёд{" "}
            <select value={future} onChange={(e) => N(+e.target.value)}>
              {leads.map((n) => (
                <option key={n} value={n}>
                  {n} д.
                </option>
              ))}
            </select>
          </label>
          <select
            aria-label="Детализация"
            value={unit}
            onChange={(e) => U(e.target.value)}
          >
            {["День", "Неделя", "Месяц"].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          {[80, 95].map((n) => (
            <button key={n} aria-pressed={level === n} onClick={() => I(n)}>
              {n}%
            </button>
          ))}
        </div>
        <p>
          Выпуск {new Date(run[3]).toLocaleString("ru-RU", {timeZone:"Europe/Moscow"})} МСК · Данные по {stamp(cutoff)} · {points.length}{" "}
          сочетаний адресов и должностей. Показатели +1…+30 отсчитываются от
          выпуска.
        </p>
        <p>
          Модель {version}. {version === "last-3" ? "Базовый прогноз повторяет последнюю потребность. Расчёт ML для этого выпуска отсутствует." : version === "guarded-3" ? "Для каждого срока выбирается ансамбль или последнее значение по результатам проверки." : ""}
        </p>
        <p>
          Сравнение за неделю — {stamp(issue)} → {stamp(move(issue, 7))}.{" "}
          {current === null
            ? "Нет подтверждённого факта на дату выпуска. Изменения и рейтинг скрыты."
            : ""}
        </p>
        {(days.length < 30 || diff(issue, cutoff) > 0) && (
          <div className={css.warn}>
            Повышенная неопределённость. За 30 дней подтверждено {days.length}{" "}
            дат. Отставание на дату выпуска — {diff(issue, cutoff)} д. До сверки
            видны полученные заявки. Непроверенные дни исключены из среднего и
            оценки точности.
          </div>
        )}
      </section>
      <section>
        <details>
          <summary style={{ cursor: "pointer" }}>
            Контроль качества · {issues.length} сигналов по выборке · требуют
            привязки {unassigned}
          </summary>
          {data.canConfirm && mode === "Актуальный" && (
            <VerifyDay key={run[0]} batch={run[0]} cutoff={cutoff} today={today} />
          )}
          <p>
            Проверка за 30 дней до выпуска. Пропуски исключаются из расчёта.
            Выбросы сохранены.
          </p>
          <div className={style.scroll}>
            {issues.map((v) => (
              <p key={v}>{v}</p>
            ))}
          </div>
          <h3>Выгрузки по городам за последние 90 дней</h3>
          <div className={style.scroll}>
            {files === null
              ? "Ошибка проверки"
              : !files
                ? "Проверяем…"
                : warnings?.length
                  ? warnings.map(([d, c, s, n]) => (
                      <p key={d + c + s}>
                        {stamp(d)} · {c} · {s} — {n}
                      </p>
                    ))
                  : "Замечаний нет"}
          </div>
        </details>
      </section>
      <div className={style.stats}>
        {cards.map(([name, value]) => (
          <section key={name}>
            <small>{name}</small>
            <strong style={{ display: "block" }}>{value}</strong>
          </section>
        ))}
      </div>
      <div id="forecast-plot">
        <ForecastChart
          rows={aggregate(chart, unit)}
          today={today}
          level={level}
        />
      </div>
      <section>
        <h3>Прогноз по районам</h3>
        <div className={css.tools}>
          <input
            placeholder="Поиск района"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          <label>
            Изменение от{" "}
            <input
              type="number"
              min={0}
              style={{ width: 80 }}
              value={floor}
              onChange={(e) => T(+e.target.value)}
            />{" "}
            чел.
          </label>
          <button
            onClick={() =>
              excel(
                [headers, ...list.map((g) => [g.name, ...g.values])],
                "Районы",
              )
            }
          >
            Excel
          </button>
        </div>
        <div className={style.scroll}>
          <table>
            <thead>
              <tr>
                {headers.map((h, i) => (
                  <th key={h}>
                    <button
                      onClick={() => {
                        S(i);
                        D(i === sort ? -sign : -1);
                      }}
                    >
                      {h}
                      {i === sort ? (sign > 0 ? " ↑" : " ↓") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.flatMap((g) => [
                render(g),
                ...(expanded === g.name
                  ? group(g.ps, (p) => p[4]).map((pair) =>
                      render(describe(pair), true),
                    )
                  : []),
              ])}
            </tbody>
          </table>
        </div>
      </section>
      <div className={style.grid}>
        {[up, down].map((gs, i) => (
          <section key={i}>
            <h3>{i ? "Ожидаемое снижение" : "Точки роста потребности"}</h3>
            {gs.length
              ? gs.slice(0, 6).map((g) => (
                  <p key={g.name}>
                    <button onClick={() => focus(g.ps)}>{g.name}</button>{" "}
                    {fmt(g.values[0])} → {fmt(g.values[3])} · {pct(g.values[7])}
                    <br />
                    <small>
                      {g.probability
                        ? "Вероятность " +
                          (i ? "снижения" : "роста") +
                          " " +
                          pct(g.probability.p) +
                          " · " +
                          g.probability.n +
                          " дат · Brier " +
                          fmt(g.probability.brier)
                        : "Вероятность не оценена"}
                    </small>
                  </p>
                ))
              : "Нет сопоставимых изменений"}
          </section>
        ))}
      </div>
      <section>
        <h3>Точность рабочих прогнозов</h3>
        <div className={css.tools}>
          <select
            aria-label="Период оценки"
            value={period}
            onChange={(e) => {
              W(+e.target.value);
              From("");
              To("");
            }}
          >
            {[7, 14, 30, 60, 90].map((n) => (
              <option value={n} key={n}>
                {n} д.
              </option>
            ))}
          </select>
          {[from, to].map((v, i) => (
            <input
              key={i}
              aria-label={i ? "По" : "С"}
              type="date"
              min={move(last, -89)}
              max={last}
              value={v}
              onChange={(e) => (i ? To : From)(e.target.value)}
            />
          ))}
        </div>
        {accuracy === null && (
          <p>
            Пока недостаточно совпадений факта и сохранённого прогноза для
            оценки точности.
          </p>
        )}
        <div className={style.scroll}>
          <table>
            <thead>
              <tr>
                {[
                  "Горизонт, д.",
                  "Дат",
                  "Точность %",
                  "MAE",
                  "RMSE",
                  "WAPE %",
                  "Bias %",
                  "MASE",
                  "Покрытие %",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {scores.map((s) => (
                <tr key={s[0]}>
                  {s.map((v, i) => (
                    <td key={i}>{fmt(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <h3>Вывод на 7 дней</h3>
        <p>
          {current === null || next === null
            ? "Недостаточно данных для сравнения."
            : "По выбранным территориям ожидается " +
              (next > current
                ? "рост"
                : next < current
                  ? "снижение"
                  : "сохранение уровня") +
              " с " +
              current +
              " до " +
              next +
              " позиций. Районов с ростом — " +
              up.length +
              ", со снижением — " +
              down.length +
              "."}
        </p>
        <p>
          {version === "last-3"
            ? "Резервный прогноз сохраняет последний доступный уровень."
            : version === "guarded-3"
              ? "Ансамбль применяется только при выигрыше у последнего известного уровня на отложенных датах. Иначе используется последний уровень."
              : version === "ml-calendar-2"
                ? "Ансамбль CatBoost, SARIMAX, ETS и двух базовых моделей. Учитываются праздники и переносы выходных."
                : "Базовый расчёт по уровню спроса, тренду, дню недели и движению LPD."}{" "}
          Ориентировочный диапазон доступен по дням после 20 проверенных ошибок
          для того же срока, территории и версии модели.
        </p>
        <p>
          Вероятность показывается для актуального выпуска при наличии факта за
          день выпуска и минимум 20 сопоставимых семидневных прогнозов за 90
          дней. Brier оценивает ошибку вероятности. Меньше — лучше.
        </p>
        <p>
          Факт — уникальные LPD за день по выгрузкам. В недельном и месячном
          виде показано среднее по доступным дням. В фиксированном режиме график
          показывает только выпуски за выбранное число дней до даты. Таблица и
          карточки относятся к выбранному выпуску.
        </p>
      </section>
    </>
  );
}
