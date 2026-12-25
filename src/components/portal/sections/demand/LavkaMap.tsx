"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  periods,
  type Snapshot,
} from "@/lib/portal/lavkaData";
import {
  type Range, type Row, addressCount, comparePeriods, expand, groups,
  districtTrend, inRange, invalidRange, norm, percent, rankingTsv, schedule, unique,
} from "@/lib/portal/lavkaAnalytics";
import shapes from "./lavkaDistricts.json";
import { useAddressReads } from "../../context/AddressReads";
import css from "./LavkaMap.module.css";

const fmt = (n: number) => n.toLocaleString("ru-RU");
const date = (v: string) => v.split("-").reverse().join(".");
const label = ([a, b]: string[]) =>
  a === b ? date(a) : date(a) + " – " + date(b);
function table(headers: string[], body: ReactNode) {
  return (
    <div className={css.scroll}>
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{body}</tbody>
      </table>
    </div>
  );
}
function csv(rows: string[][]) {
  const text = rows
    .map((row) =>
      row
        .map(
          (cell) =>
            '"' +
            (/^[\s]*[=+@-]/.test(cell) ? "'" : "") +
            cell.replaceAll('"', '""') +
            '"',
        )
        .join(";"),
    )
    .join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(["\ufeff", text], { type: "text/csv;charset=utf-8" }),
  );
  link.download = "Лавка-адреса.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
function CopyRanking({ text }: { text: string }) {
  const [status, setStatus] = useState<"idle" | "done" | "manual">("idle");
  useEffect(() => {
    if (status !== "done") return;
    const timer = window.setTimeout(() => setStatus("idle"), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("done");
    } catch {
      setStatus("manual");
    }
  }

  return (
    <>
      <button type="button" onClick={copy} disabled={!text} aria-live="polite">
        {status === "done" ? "Скопировано" : "Скопировать районы и проценты"}
      </button>
      {status === "manual" && (
        <label>
          Браузер заблокировал копирование. Выделите текст и скопируйте вручную.
          <textarea
            readOnly
            rows={5}
            style={{ width: "100%" }}
            value={text}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      )}
    </>
  );
}

function TrendChart({ trend, lag, selected, onSelect }: {
  trend: NonNullable<ReturnType<typeof districtTrend>>;
  lag: number;
  selected: string;
  onSelect: (name: string) => void;
}) {
  const item = trend.items.find(r => r.name === selected) ?? trend.items[0];
  if (!item) return null;
  const step = Math.max(1, Math.ceil(Math.max(...item.values.map(v => v ?? 0)) / 4));
  const x = (i: number) => 80 + 110 * i;
  const y = (v: number) => 260 - v * 52 / step;
  return (
    <>
      <div className={css.line}>
        <select aria-label="Район на графике" style={{ maxWidth: "100%" }}
          value={item.name} onChange={e => onSelect(e.target.value)}>
          {trend.items.slice().sort((a, b) => a.name.localeCompare(b.name, "ru"))
            .map(r => <option key={r.name}>{r.name}</option>)}
        </select>
        <strong className={item.delta ? item.delta > 0 ? css.rise : css.fall : undefined}>
          {item.delta === null ? "Нет данных для сравнения" : !item.delta ? "Без изменений" :
            (item.delta > 0 ? "↑ +" : "↓ −") + fmt(Math.abs(item.delta)) +
            (item.before ? " (" + percent(Math.abs(item.delta), item.before) + ")" : " (с нуля)")}
        </strong>
      </div>
      <div className={css.scroll}>
        <svg viewBox="0 0 920 320" style={{ minWidth: 650, maxWidth: 1180, margin: "auto" }}
          role="img" aria-label={item.name + ". " + trend.dates.map((d,i) =>
            date(d) + " — " + (item.values[i] ?? "нет данных")).join(", ")}>
          {[7 - lag, 7].map(i => <rect key={i} x={x(i)-44} y={12} width={88} height={300} rx={10} fill="#edf6ff" />)}
          {[0,1,2,3,4].map(t => (
            <g key={t}>
              <line x1={55} x2={900} y1={y(t*step)} y2={y(t*step)} stroke="#dbe5f0" />
              <text x={45} y={y(t*step)+5} textAnchor="end" fill="#526984">{fmt(t*step)}</text>
            </g>
          ))}
          {item.values.map((v,i) => {
            const prev = item.values[i-1];
            return (
              <g key={trend.dates[i]} textAnchor="middle" fill="#163456">
                {v !== null && prev != null && <line x1={x(i-1)} x2={x(i)}
                  y1={y(prev)} y2={y(v)} stroke="#0866ca" strokeWidth={3} />}
                {v !== null && <circle cx={x(i)} cy={y(v)} r={5} fill="#0866ca" />}
                <text x={x(i)} y={v === null ? 240 : y(v)-14} fontWeight={700}>{v ?? "—"}</text>
                <text x={x(i)} y={294}>{new Date(trend.dates[i]).toLocaleDateString("ru-RU", {
                  weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC",
                })}</text>
              </g>
            );
          })}
        </svg>
      </div>
    </>
  );
}

export function LavkaMap() {
  const reads = useAddressReads();
  const [records, setRecords] = useState<Snapshot[]>();
  const [failed, fail] = useState(false);
  const [revision, reload] = useState(0);
  useEffect(() => {
    let request: AbortController | undefined;
    async function load() {
      if (request || document.hidden) return;
      const ctrl = new AbortController();
      request = ctrl;
      try {
        const data = await reads.history(ctrl.signal);
        if (!ctrl.signal.aborted) {
          setRecords(data);
          fail(false);
        }
      } catch {
        if (!ctrl.signal.aborted) fail(true);
      } finally {
        request = undefined;
      }
    }
    void load();
    const timer = setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    return () => {
      request?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [revision, reads]);
  const [city, setCity] = useState("Москва");
  const [oblast, setOblast] = useState(true);
  const [byKey, setByKey] = useState(false);
  const [range, setRange] = useState<Range>(["", ""]);
  const [day, setDay] = useState("");
  const [district, select] = useState("");
  const [query, search] = useState("");
  const all = useMemo(() => expand(records ?? []), [records]);
  const cities = useMemo(() => [
    ...new Set(["Москва", "Санкт-Петербург", ...all.map((r) => r.city)]),
  ], [all]);
  const base = useMemo(() => all.filter(
    (r) => r.city === city && (oblast || r.area === "city"),
  ), [all, city, oblast]);
  const weeks = useMemo(() => periods([...new Set(all.map((r) => r.date))]), [all]);
  const period = !range[0] && !range[1] ? "" :
    weeks.find(([a, b]) => a === range[0] && b === range[1])?.[0] ?? "custom";
  const rows = useMemo(() => inRange(base, day ? [day, day] : range), [base, day, range]);
  const comparisons = useMemo(() => comparePeriods(rows, weeks, day ? [day, day] : range),
    [rows, weeks, day, range]);
  const days = useMemo(() => groups(rows, (r) => r.date, byKey).sort((a, b) =>
    a.name.localeCompare(b.name),
  ), [rows, byKey]);
  const maxDay = Math.max(1, ...days.map(d => d.value));
  const [lag, setLag] = useState(7);
  const [chart, setChart] = useState(false);
  const [chartDistrict, setChartDistrict] = useState("");
  const trendEnd = days.at(-1)?.name ?? "";
  const trend = useMemo(() => districtTrend(base, trendEnd, lag, byKey),
    [base, trendEnd, lag, byKey]);
  const districts = useMemo(() => groups(rows, (r) => r.district, byKey), [rows, byKey]);
  const popular = useMemo(() => districts.map(g => ({
    g, best: groups(g.data, schedule, byKey)[0],
  })), [districts, byKey]);
  const shapesHere =
    city === "Москва"
      ? shapes.msk
      : city === "Санкт-Петербург"
        ? shapes.spb
        : [];
  const covered = new Set(shapesHere.map((p) => norm(p.name)));
  const missing = districts.filter(
    (g) => g.data[0].area === "city" && !covered.has(norm(g.name)),
  );
  const mapData = new Map(
    districts
      .filter((g) => g.data[0].area === "city")
      .map((g) => [norm(g.name), g]),
  );
  const max = Math.max(1, ...[...mapData.values()].map((g) => g.value));
  const keys = useMemo(() => unique(rows), [rows]);
  const denominator = byKey ? keys : rows.length;
  const rankingText = useMemo(() => rankingTsv(districts, denominator), [districts, denominator]);
  const selected = useMemo(() => district
    ? rows.filter((r) => r.district === district)
    : rows, [district, rows]);
  const schedules = useMemo(() => groups(rows, schedule, byKey), [rows, byKey]);
  const selectedSchedules = useMemo(() => selected === rows
    ? schedules : groups(selected, schedule, byKey), [selected, rows, schedules, byKey]);
  const needle = norm(query);
  const filtered = useMemo(() => !needle ? selected : selected.filter((r) =>
    [r.address, r.district, r.metro, r.job, r.key].some((v) =>
      norm(v).includes(needle),
    ),
  ), [selected, needle]);
  const addresses = useMemo(() => groups(
    filtered,
    (r) => JSON.stringify([r.address, r.district]),
    byKey,
  ), [filtered, byKey]);
  const head = [
    "Адрес",
    "Район / округ",
    "Упоминания",
    "Уникальные LPD",
    "Доля",
  ];
  const cells = addresses.map((g) => [
    g.data[0].address,
    g.data[0].district,
    String(g.data.length),
    String(g.keys),
    percent(g.value, denominator),
  ]);
  const reset = () => {
    setDay("");
    select("");
    search("");
  };
  function pick(name: string) {
    select(name === district ? "" : name);
    search("");
    document
      .getElementById("lavka-detail")
      ?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function applyRange(next: Range) {
    setRange(next);
    reset();
  }
  function choose(w: string) {
    const week = weeks.find(([start]) => start === w);
    applyRange(week ? [week[0], week[1]] : ["", ""]);
    document.getElementById("lavka-top")?.scrollIntoView({ block: "start" });
  }
  function bars(data: Row[], rank = false) {
    const list = rank ? districts : data === rows ? schedules : selectedSchedules;
    const total = data === rows ? denominator : byKey ? unique(data) : data.length;
    return (
      <div className={css.bars}>
        {list.map((g) => (
          <button
            type="button"
            key={g.name}
            disabled={!rank}
            aria-pressed={rank && district === g.name}
            onClick={() => pick(g.name)}
          >
            <span>{g.name}</span>
            <b>
              {fmt(g.value)} · {percent(g.value, total)}
            </b>
            <i
              style={{
                width: (100 * g.value) / Math.max(1, list[0].value) + "%",
              }}
            />
          </button>
        ))}
      </div>
    );
  }
  function option(text: string, active: boolean, fn: () => void) {
    return (
      <button key={text} type="button" aria-pressed={active} onClick={fn}>
        {text}
      </button>
    );
  }
  const cards = [
    ["Упоминания", fmt(rows.length)],
    ["Уникальные LPD", fmt(keys)],
    ["Адреса", fmt(addressCount(rows))],
    ["Районы / округа", fmt(districts.length)],
    ["Лидер", districts[0]?.name || "—"],
  ];
  return (
    <div className={css.page} id="lavka-top">
      <section>
        <div className={css.line}>
          <div>
            <small>ЯНДЕКС ЛАВКА　/　АНАЛИТИКА ПО КАРТЕ</small>
            <h2>Где нужны сотрудники</h2>
          </div>
          <button type="button" onClick={() => reload((v) => v + 1)}>
            Обновить
          </button>
        </div>
        <p>
          Источник — раздел «Адреса». Каждая строка выгрузки даёт упоминание.
          В метрике «Уникальные LPD» каждый номер учитывается один раз за выбранный период.
        </p>
        {failed && (
          <p role="alert">
            Ошибка обновления.{" "}
            {records ? "Показаны последние полученные данные." : ""} Проверьте
            подключение и повторите загрузку.
          </p>
        )}
        <div className={css.controls}>
          <div>
            <small>География</small>
            {cities.map((c) =>
              option(
                c === "Москва"
                  ? "Москва + МО"
                  : c === "Санкт-Петербург"
                    ? "Санкт-Петербург + ЛО"
                    : c,
                c === city,
                () => {
                  setCity(c);
                  reset();
                },
              ),
            )}
          </div>
          <div>
            <small>Границы анализа</small>
            {option("Город + область", oblast, () => {
              setOblast(true);
              reset();
            })}
            {option("Только город", !oblast, () => {
              setOblast(false);
              reset();
            })}
          </div>
          <div>
            <small>Метрика спроса</small>
            {option("Упоминания", !byKey, () => setByKey(false))}
            {option("Уникальные LPD", byKey, () => setByKey(true))}
          </div>
          <label>
            <small>Период анализа</small>
            <select value={period} onChange={(e) => choose(e.target.value)}>
              <option value="">Весь период</option>
              {period === "custom" && <option value="custom">Свой период</option>}
              {weeks.map((w) => (
                <option key={w[0]} value={w[0]}>
                  {label(w)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <small>Дата с</small>
            <input type="date" value={range[0]} onChange={e => applyRange([e.currentTarget.value, range[1]])} />
          </label>
          <label>
            <small>Дата по</small>
            <input type="date" value={range[1]} onChange={e => applyRange([range[0], e.currentTarget.value])} />
          </label>
          {(period || day) && <button type="button" onClick={() => applyRange(["", ""])}>Сбросить даты</button>}
        </div>
        {weeks
          .slice(-2)
          .map((w) => option(label(w), period === w[0], () => choose(w[0])))}
        {day && option(date(day) + " ×", true, reset)}
        {rows.some((r) => !r.key) && (
          <p>
            Записи без номера задачи входят только в упоминания. Ручная карточка
            без истории учитывается один раз на дату создания.
          </p>
        )}
      </section>
      {!records ? (
        <p role="status">{failed ? "Данные недоступны" : "Загрузка данных…"}</p>
      ) : invalidRange(range) ? (
        <p role="alert">Дата начала позже даты окончания. Проверьте период.</p>
      ) : !records.length ? (
        <p>
          Нет доступных записей Лавки. Проверьте доступ к проекту, адресам и
          потребности.
        </p>
      ) : (
        <>
          <div className={css.stats}>
            {cards.map(([name, value]) => (
              <section key={name}>
                <small>{name}</small>
                <strong>{value}</strong>
              </section>
            ))}
          </div>
          {!rows.length && (
            <p role="status">
              За выбранный период нет записей. Выберите другой период или город.
            </p>
          )}
          {trend && (
            <section className={css.trend}>
              <div className={css.line}>
                <h3>Динамика потребности по районам · {city}</h3>
                <div role="group" aria-label="Вид динамики">
                  {option("Таблица", !chart, () => setChart(false))}
                  {option("График", chart, () => setChart(true))}
                </div>
                <div>
                  {option("К прошлой неделе", lag === 7, () => setLag(7))}
                  {option("К предыдущему дню", lag === 1, () => setLag(1))}
                </div>
              </div>
              <p>
                {byKey ? "Уникальные LPD" : "Упоминания"} за {date(trendEnd)} относительно{" "}
                {date(trend.dates[7 - lag])}. Последняя дата с данными в выбранном периоде
                и семь дней до неё, включая даты за пределами периода.
              </p>
              <p>Прочерк — нет записей по городу за день. Ноль — по району нет значений при текущих фильтрах.</p>
              {chart ? <TrendChart trend={trend} lag={lag} selected={chartDistrict || district}
                onSelect={setChartDistrict} /> : table(
                ["Район / округ", "Изменение", ...trend.dates.slice().reverse().map(d =>
                  new Date(d).toLocaleDateString("ru-RU", {
                    weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC",
                  }),
                )],
                trend.items.map(({ name, values, before, delta }) => (
                  <tr key={name}>
                    <td><button type="button" title="Открыть график района"
                      onClick={() => { setChartDistrict(name); setChart(true); }}>{name}</button></td>
                    <td>
                      {delta === null ? "—" : delta === 0 ? "Без изменений" : (
                        <strong className={delta > 0 ? css.rise : css.fall}>
                          {delta > 0 ? "↑ +" : "↓ −"}{fmt(Math.abs(delta))}
                          {before ? " (" + percent(Math.abs(delta), before) + ")" : " (с нуля)"}
                        </strong>
                      )}
                    </td>
                    {values.slice().reverse().map((v, i) => (
                      <td key={trend.dates[7 - i]} className={i === 0 || i === lag ? css.compared : undefined}>
                        {v === null ? "—" : fmt(v)}
                      </td>
                    ))}
                  </tr>
                )),
              )}
            </section>
          )}
          <div className={css.grid}>
            <section>
              <h3>Тепловая карта районов</h3>
              <p>
                Чем темнее район, тем выше спрос. Округа области доступны в
                рейтинге.
              </p>
              <svg viewBox="0 0 780 600" aria-label="Карта районов">
                {shapesHere.map((p) => {
                  const g = mapData.get(norm(p.name));
                  const t = Math.pow((g?.value ?? 0) / max, 0.64);
                  return (
                    <path
                      key={p.name}
                      d={p.path}
                      stroke="#fff"
                      strokeWidth="1.3"
                      fill={
                        g && district === g.name
                          ? "#fa8d32"
                          : t
                            ? "hsl(213 83% " + (94 - 68 * t) + "%)"
                            : "#e4eaf2"
                      }
                      onClick={() => g && pick(g.name)}
                    >
                      <title>{p.name + " · " + (g?.value || 0)}</title>
                    </path>
                  );
                })}
              </svg>
              <div className={css.legend}>
                0 <i /> {fmt(max)}
              </div>
              {!!missing.length && (
                <p>
                  Без контура на карте — {missing.map((x) => x.name).join(", ")}
                  . Они учтены в рейтинге.
                </p>
              )}
            </section>
            <section>
              <div className={css.line}>
                <h3>Рейтинг районов и округов</h3>
                <CopyRanking key={rankingText} text={rankingText} />
              </div>
              {bars(rows, true)}
            </section>
          </div>
          <section id="lavka-detail">
            <div className={css.line}>
              <h3>{district || "Все адреса по убыванию спроса"}</h3>
              <button type="button" onClick={() => csv([head, ...cells])}>
                Скачать CSV
              </button>
            </div>
            {district && (
              <>
                <p>
                  {addressCount(selected)} адресов · {selected.length}{" "}
                  упоминаний · {unique(selected)} уникальных LPD
                </p>
                {bars(selected)}
              </>
            )}
            <input
              type="search"
              placeholder="Адрес, район, метро, должность или LPD"
              aria-label="Поиск адресов"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <button
              type="button"
              onClick={() => {
                select("");
                search("");
              }}
            >
              Сбросить район и поиск
            </button>
            <p>
              Найдено адресов — {addressCount(filtered)}. Доля от общего спроса
              за выбранный период.
            </p>
            {table(
              head,
              cells.map((row, i) => (
                <tr key={addresses[i].name}>
                  {row.map((v, j) => (
                    <td key={j}>{v}</td>
                  ))}
                </tr>
              )),
            )}
          </section>
          <div className={css.grid}>
            <section>
              <h3>Динамика по дням</h3>
              <p>
                Нажмите на дату, чтобы отфильтровать отчёт. Повторное нажатие
                отменяет выбор.
              </p>
              <div className={css.days}>
                {days.map((d) => (
                  <button
                    key={d.name}
                    type="button"
                    aria-pressed={day === d.name}
                    onClick={() => {
                      reset();
                      setDay(day === d.name ? "" : d.name);
                      document.getElementById("lavka-top")?.scrollIntoView();
                    }}
                  >
                    <b>{d.value}</b>
                    <i
                      style={{
                        height: Math.max(
                          2,
                          (150 * d.value) / maxDay,
                        ),
                      }}
                    />
                    {date(d.name).slice(0, 5)}
                  </button>
                ))}
              </div>
            </section>
            <section>
              <h3>Популярность графиков</h3>
              {bars(rows)}
            </section>
          </div>
          <section>
            <h3>Самые популярные графики по каждому району</h3>
            {table(
              [
                "Район / округ",
                "Частый график",
                "Количество",
                "Доля в районе",
                "Всего в районе",
              ],
              popular.map(({ g, best }) => {
                return (
                  <tr key={g.name}>
                    <td>
                      {option(g.name, g.name === district, () => pick(g.name))}
                    </td>
                    <td>{best.name}</td>
                    <td>{best.value}</td>
                    <td>{percent(best.value, g.value)}</td>
                    <td>{g.value}</td>
                  </tr>
                );
              }),
            )}
          </section>
          <section>
            <h3>Сравнение периодов</h3>
            {table(
              ["Период", "Упоминания", "LPD", "Адреса", "Доля упоминаний"],
              comparisons.map(({ w, total, keys, count, share }) => {
                return (
                  <tr key={w[0]}>
                    <td>
                      {option(label(w), w[0] === range[0] && w[1] === range[1], () => applyRange(w))}
                    </td>
                    <td>{fmt(total)}</td>
                    <td>{fmt(keys)}</td>
                    <td>{count}</td>
                    <td>{share}</td>
                  </tr>
                );
              }),
            )}
          </section>
        </>
      )}
    </div>
  );
}
