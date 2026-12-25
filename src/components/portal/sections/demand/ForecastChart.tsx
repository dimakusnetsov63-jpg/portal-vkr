import { useState, useRef } from "react";
import { type Row, change, valid } from "@/lib/portal/forecast";
import css from "./Forecast.module.css";
import { holiday, nonWorking } from "@/lib/portal/forecastChecks";
export const fmt = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
export const stamp = (d: string) =>
  d ? d.split("-").reverse().join(".") : "—";
export async function excel(rows: (string | number | null)[][], name: string) {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook(),
    sheet = book.addWorksheet(name);
  sheet.addRows(rows);
  sheet.getRow(1).font = { bold: true };
  sheet.columns.forEach((c, i) => (c.width = i ? 20 : 42));
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]));
  link.download = name + ".xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
export function ForecastChart({
  rows,
  today,
  level,
}: {
  rows: Row[];
  today: string;
  level: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [fact, F] = useState(true),
    [pred, P] = useState(true),
    [zoom, Z] = useState(1),
    [hover, H] = useState("");
  const data = rows;
  const max = Math.max(
    1,
    ...data
      .flatMap((r) => [fact ? r.actual : 0, pred ? (r.high ?? r.forecast) : 0])
      .filter(valid),
  );
  const x = (i: number) => 62 + (940 * i) / Math.max(1, data.length - 1),
    y = (v: number) => 292 - (248 * v) / max;
  const r =
    data.find((d) => d.date === hover) ??
    data.find((d) => d.forecast !== null && d.date > today) ??
    data.at(-1);
  const pair =
    r?.paired !== undefined
      ? r.paired
      : r?.verified !== false && r?.actual != null && r.forecast !== null
        ? [r.actual, r.forecast]
        : null;
  async function png() {
    const svg = ref.current!;
    const img = new Image();
    img.src = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(svg)], {
        type: "image/svg+xml",
      }),
    );
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 2120;
    c.height = 680;
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
    const a = document.createElement("a");
    a.href = c.toDataURL();
    a.download = "Лавка.png";
    a.click();
  }
  return (
    <section className={css.chart}>
      <div className={css.tools}>
        <h3>Потребность, чел.</h3>
        <button aria-pressed={fact} onClick={() => F(!fact)}>
          ━ Факт
        </button>
        <button aria-pressed={pred} onClick={() => P(!pred)}>
          ┄ Прогноз · {level}%
        </button>
        <button onClick={() => Z(Math.max(1, zoom - 1))}>−</button>
        {zoom}×<button onClick={() => Z(Math.min(12, zoom + 1))}>+</button>
        <button
          onClick={() =>
            document.fullscreenElement
              ? document.exitFullscreen()
              : ref.current?.closest("section")?.requestFullscreen()
          }
        >
          На весь экран
        </button>
        <button onClick={png}>PNG</button>
        <button
          onClick={() =>
            excel(
              [
                [
                  "Дата",
                  "Факт",
                  "Прогноз",
                  "Нижняя",
                  "Верхняя",
                  "Выпуск",
                  "Горизонт",
                  "Статус факта",
                ],
                ...data.map((d) => [
                  d.date,
                  d.actual,
                  d.forecast,
                  d.low,
                  d.high,
                  d.issued,
                  d.horizon,
                  d.actual === null
                    ? "Нет данных"
                    : d.verified === false
                      ? "Предварительно"
                      : "Подтверждено",
                ]),
              ],
              "Прогноз",
            )
          }
        >
          Excel
        </button>
      </div>
      <div style={{ overflowX: "auto" }}>
        <svg
          ref={ref}
          viewBox="0 0 1060 340"
          width={1060}
          height={340}
          style={{
            width: zoom * 100 + "%",
            minWidth: 700,
            height: "auto",
            maxHeight: "70vh",
          }}
          fontFamily="Arial"
          fontSize="13"
          fill="#435871"
        >
          <defs>
            <linearGradient id="ocean" x2="0" y2="1">
              <stop stopColor="#0d73e5" stopOpacity=".3" />
              <stop offset="1" stopColor="#0d73e5" stopOpacity=".02" />
            </linearGradient>
          </defs>
          <rect width="1060" height="340" fill="white" />
          {[0, 1, 2, 3, 4].map((t) => (
            <g key={t}>
              <text x="54" textAnchor="end" y={y((max * t) / 4) + 4}>
                {fmt((max * t) / 4)}
              </text>
              <line
                x1="62"
                x2="1010"
                y1={y((max * t) / 4)}
                y2={y((max * t) / 4)}
                stroke="#e0e9f4"
              />
            </g>
          ))}
          {data.map((d, i) => {
            const b = data[i - 1],
              w = 940 / Math.max(1, data.length - 1),
              a = x(i - 1),
              u = x(i);
            return (
              <g key={d.date}>
                {data.length > 1 && nonWorking(d.date) && (
                  <rect
                    x={u - w / 2}
                    y={36}
                    width={w}
                    height={256}
                    fill={holiday(d.date) ? "#e59b20" : "#8397b3"}
                    opacity={holiday(d.date) ? ".17" : ".08"}
                  />
                )}
                {i % Math.ceil(data.length / 12) === 0 && (
                  <text x={u} y={318} textAnchor="middle">
                    {stamp(d.date).slice(0, 5)}
                  </text>
                )}
                {d.date === today && (
                  <>
                    <line x1={u} x2={u} y1="26" y2="292" stroke="#667995" />
                    <text x={u} y={20} textAnchor="middle">
                      Сегодня
                    </text>
                  </>
                )}
                {fact && d.actual !== null && (
                  <>
                    {b?.actual != null && (
                      <>
                        <polygon
                          points={
                            a +
                            ",292 " +
                            a +
                            "," +
                            y(b.actual) +
                            " " +
                            u +
                            "," +
                            y(d.actual) +
                            " " +
                            u +
                            ",292"
                          }
                          fill="url(#ocean)"
                        />
                        <line
                          x1={a}
                          y1={y(b.actual)}
                          x2={u}
                          y2={y(d.actual)}
                          stroke="#0866ca"
                          strokeWidth="3"
                        />
                      </>
                    )}
                    <circle cx={u} cy={y(d.actual)} r={3} fill="#0866ca" />
                  </>
                )}
                {pred && d.forecast !== null && (
                  <>
                    {b?.low != null &&
                      b.high !== null &&
                      d.low !== null &&
                      d.high !== null && (
                        <polygon
                          points={
                            a +
                            "," +
                            y(b.low) +
                            " " +
                            a +
                            "," +
                            y(b.high) +
                            " " +
                            u +
                            "," +
                            y(d.high) +
                            " " +
                            u +
                            "," +
                            y(d.low)
                          }
                          fill="#854cd8"
                          opacity=".16"
                        />
                      )}
                    {b?.forecast != null && (
                      <line
                        x1={a}
                        x2={u}
                        y1={y(b.forecast)}
                        y2={y(d.forecast)}
                        stroke="#793dcc"
                        strokeDasharray="6 4"
                        strokeWidth={3}
                      />
                    )}
                    <circle cx={u} cy={y(d.forecast)} r={3} fill="#793dcc" />
                  </>
                )}
                {hover === d.date && (
                  <line
                    x1={u}
                    x2={u}
                    y1="36"
                    y2="292"
                    stroke="#354860"
                    strokeDasharray="3 4"
                  />
                )}
                <rect
                  x={u - w / 2}
                  width={w}
                  height={330}
                  fill="transparent"
                  onPointerEnter={() => H(d.date)}
                  onClick={() => H(d.date)}
                />
              </g>
            );
          })}
        </svg>
      </div>
      {r && (
        <div className={css.info}>
          <b>
            {new Date(r.date).toLocaleDateString("ru-RU", {
              dateStyle: "full",
              timeZone: "UTC",
            })}
          </b>{" "}
          {holiday(r.date)} · {r.verified === false ? "Получено" : "Факт"}{" "}
          {fmt(r.actual)} · Прогноз {fmt(r.forecast)} · Диапазон {fmt(r.low)} –{" "}
          {fmt(r.high)} · Выпуск {stamp(r.issued)} · Горизонт {fmt(r.horizon)}{" "}
          д.
          {pair ? (
            <>
              {" "}
              · Отклонение {r.paired ? "по общим датам" : ""}{" "}
              {fmt(pair[0] - pair[1])} · Ошибка{" "}
              {pair[0] ? fmt(Math.abs(change(pair[1], pair[0])!)) + "%" : "—"} ·
              В интервале{" "}
              {r.low === null || r.high === null
                ? "—"
                : pair[0] >= r.low && pair[0] <= r.high
                  ? "да"
                  : "нет"}
            </>
          ) : (
            " · Отклонение — · Ошибка —"
          )}
        </div>
      )}
    </section>
  );
}
