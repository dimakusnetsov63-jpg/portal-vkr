"use client";
import { Calculator } from "lucide-react";
import { useRef, useState } from "react";
import { build, ops, parseCSV, price } from "./engine.mjs";
import css from "./calculations.module.css";
type Cell = string | number;
type Tables = Record<string, Cell[][]>;
function save(rows: Cell[][], tab: string) {
  const csv = rows
    .map((r) =>
      r
        .map(
          (x) =>
            '"' +
            String(x)
              .replace(/^\s*[=+@-]/, "'$&")
              .replaceAll('"', '""') +
            '"',
        )
        .join(";"),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
  );
  a.download = tab + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function Calculations({ buttonClass }: { buttonClass: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button className={buttonClass} onClick={() => ref.current?.showModal()}>
        <Calculator size={18} aria-hidden="true" /> Расчёты ОР
      </button>
      <dialog className={css.modal} ref={ref}>
        <Report close={() => ref.current?.close()} />
      </dialog>
    </>
  );
}
export function Report({ close }: { close?: () => void }) {
  const [tables, set] = useState<Tables>({});
  const [rates, edit] = useState<string[]>(ops.map(() => ""));
  const [tab, select] = useState("Начисления");
  const [query, search] = useState("");
  const [msg, status] = useState("");
  const [busy, wait] = useState(false);
  async function upload(files: File[]) {
    wait(true);
    status("Читаем CSV…");
    set({});
    edit(ops.map(() => ""));
    search("");
    select("Начисления");
    try {
      const input = await Promise.all(
        files.map(async (f) => [
          f.name,
          f.lastModified,
          parseCSV(await f.text()),
        ]),
      );
      set(build(input) as Tables);
      status("");
    } catch (e) {
      status(String(e));
    } finally {
      wait(false);
    }
  }
  const [head, ...body] = tables[tab] || [];
  const rows = body
    .filter(
      (r) =>
        tab === "Контроль" ||
        r
          .slice(1, 3)
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .map((r) =>
      tab === "Начисления"
        ? r.map((v, i) => (i === 10 ? price(r, rates) : v))
        : r,
    );
  const people = tables.Начисления?.slice(1) ?? [];
  const costs = people.map((r) => price(r, rates));
  const total = costs.some((c) => typeof c === "string")
    ? "Нет тарифа"
    : costs.reduce<number>((s, c) => s + Number(c), 0).toLocaleString("ru") +
      " сум";
  return (
    <section className={css.box}>
      <header>
        {close && <button onClick={close}>Закрыть</button>}ОТДЕЛ РЕАЛИЗАЦИИ　
        /　 УЗБЕКИСТАН<h2>Расчёты по выработке {people[0]?.[0]}</h2>
      </header>
      <p>
        Выберите вместе все накопительные CSV за один месяц. Новый импорт
        заменит текущий расчёт и сбросит ставки. Данные остаются только в этой
        вкладке до перезагрузки.
      </p>
      <label className={css.load}>
        Загрузить отчёты WMS　
        <input
          type="file"
          multiple
          accept=".csv"
          disabled={busy}
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = "";
            if (files.length) void upload(files);
          }}
        />
      </label>
      <p role="status">{msg}</p>
      {head && (
        <>
          <div className={css.stats}>
            {[
              ["Сотрудники", people.length],
              ["Человеко-дни", people.reduce((s, r) => s + Number(r[3]), 0)],
              [
                "Дни с переходами",
                people.reduce((s, r) => s + Number(r[11]), 0),
              ],
              ["Предварительно", total],
            ].map(([k, v]) => (
              <div key={k}>
                {k}
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <p>
            Проверьте комплектность на вкладке «Контроль». Без данных по
            операциям:{" "}
            {ops
              .filter((o) => !tables.Сверка.some((r) => r[3] === o))
              .join(", ") || "нет"}
            .
          </p>
          <details>
            <summary>Ставки за единицу · сум</summary>
            <p>
              Объём × ставка. Отбор по ячейкам. Только целые суммы, без премий и
              удержаний. Часы суммируются по этапам.
            </p>
            <div className={css.stats}>
              {ops.map((o, i) => (
                <label key={o}>
                  {o}
                  <input
                    type="number"
                    min="1"
                    step="1"
                    placeholder="Не задана"
                    value={rates[i]}
                    onChange={(e) =>
                      edit(rates.map((v, j) => (j === i ? e.target.value : v)))
                    }
                  />
                </label>
              ))}
            </div>
          </details>
          <nav>
            {Object.keys(tables).map((t) => (
              <button
                key={t}
                aria-pressed={tab === t}
                onClick={() => select(t)}
              >
                {t}
              </button>
            ))}
            {tab !== "Контроль" && (
              <input
                placeholder="ФИО или ID"
                aria-label="ФИО или ID"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            )}
            <button onClick={() => save([head, ...rows], tab)}>
              Скачать CSV · {rows.length}
            </button>
          </nav>
          <div className={css.scroll}>
            <table>
              <thead>
                <tr>
                  {head.map((v, i) => (
                    <th key={i}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, j) => (
                      <td key={j}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
