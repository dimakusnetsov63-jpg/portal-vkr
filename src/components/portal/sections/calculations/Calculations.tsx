"use client";
import { useRef, useState, useMemo } from "react";
import { Calculator } from "lucide-react";
import { build, parseCSV } from "./engine.mjs";
import {
  names,
  initial,
  report,
  tariff,
  sum,
  defaults,
  pad,
  type State,
} from "./payroll";
import { readManual, exportBook } from "./book";
import { save, restore, list } from "./archive";
import css from "./calculations.module.css";
function downloadCsv(rows: (string | number)[][], label: string) {
  const csv = rows
    .map((row) =>
      row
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
  a.download = "WMS_" + label + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const tabs = ["Ведомость", "Тарификация", "Загрузка WMS", "Сверка", "Архив"];
const fmt = (v: number) =>
  v.toLocaleString("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export function Calculations({
  buttonClass,
  user,
}: {
  buttonClass: string;
  user: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button className={buttonClass} onClick={() => ref.current?.showModal()}>
        <Calculator size={18} aria-hidden /> Расчёты ОР
      </button>
      <dialog className={css.modal} ref={ref} aria-label="Расчёты ОР">
        <Report user={user} close={() => ref.current?.close()} />
      </dialog>
    </>
  );
}
function Table({ rows }: { rows: (string | number)[][] }) {
  return (
    <div className={css.scroll}>
      <table>
        <thead>
          <tr>
            {rows[0]?.map((v, i) => (
              <th key={i}>{v}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(1).map((row, i) => (
            <tr key={i}>
              {row.map((v, j) => (
                <td key={j}>
                  {typeof v === "number" && !Number.isInteger(v) ? fmt(v) : v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Report({ user, close }: { user: string; close: () => void }) {
  const [s, set] = useState<State>(initial),
    [tab, go] = useState(2),
    [busy, wait] = useState(false),
    [msg, say] = useState(""),
    [q, find] = useState(""),
    [pass, pw] = useState(""),
    [items, refresh] = useState<string[]>([]);
  const r = useMemo(() => report(s), [s]),
    ready = !!r.people.length && !r.missing.length;
  const last = s.month
    ? new Date(+s.month.slice(3), +s.month.slice(0, 2), 0).getDate()
    : 31;
  const subset = r.people.filter((p) =>
    (p.name + " " + p.id).toLowerCase().includes(q.trim().toLowerCase()),
  );
  const days = Array.from({ length: last }, (_, i) => i + 1);
  function period(from: number, to: number) {
    set({ ...s, from, to, manual: [], source: "" });
    say("");
    find("");
  }
  async function run(fn: () => Promise<void>) {
    wait(true);
    say("");
    try {
      await fn();
    } catch (e) {
      say(
        e instanceof DOMException && e.name === "OperationError"
          ? "Неверный пароль или повреждён архив"
          : String(e),
      );
    } finally {
      wait(false);
    }
  }
  async function upload(files: File[]) {
    const input = await Promise.all(
      files.map(async (f) => [
        f.name,
        f.lastModified,
        parseCSV(await f.text()),
      ]),
    );
    const data = build(input);
    const log = data.Контроль as State["log"];
    const month = String(data.Сверка[1][0]);
    const coverage = log
      .filter((a) => a[1] === "Принят")
      .map((a) => Number(a[4]));
    const next = {
      ...initial,
      month,
      rows: data.База.slice(1) as State["rows"],
      rates: s.rates,
      log,
      coverage,
      to: Math.max(...coverage),
    };
    report(next);
    set(next);
    go(0);
    find("");
  }
  const daily = [
    ["Дата", "ID", "ФИО", "Операция", "Объём", "В час", "WMS"],
    ...s.rows.filter(
      (x) => +x[0].slice(0, 2) >= s.from && +x[0].slice(0, 2) <= s.to,
    ),
  ];
  const incomplete = s.coverage.some((n) => n < s.to);
  return (
    <section className={css.box}>
      <header>
        <button
          onClick={() => {
            pw("");
            close();
          }}
        >
          Закрыть
        </button>
        ОТДЕЛ РЕАЛИЗАЦИИ / UZUM<h2>Расчёты по выработке {s.month}</h2>
      </header>
      <fieldset disabled={busy}>
        <nav>
          {tabs.map((v, i) => (
            <button
              key={v}
              aria-pressed={i === tab}
              onClick={() => {
                go(i);
                say("");
                pw("");
                if (i === 4) refresh(list(user));
              }}
            >
              {v}
            </button>
          ))}
        </nav>
        {s.month && (
          <div className={css.controls}>
            <button onClick={() => period(1, 15)}>1–15</button>
            <button onClick={() => period(16, last)}>16–{last}</button>
            <button onClick={() => period(1, last)}>Весь месяц</button>С{" "}
            <select
              aria-label="Начало"
              value={s.from}
              onChange={(e) =>
                period(+e.target.value, Math.max(+e.target.value, s.to))
              }
            >
              {days.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
            по{" "}
            <select
              aria-label="Конец"
              value={s.to}
              onChange={(e) => period(s.from, +e.target.value)}
            >
              {days
                .filter((d) => d >= s.from)
                .map((d) => (
                  <option key={d}>{d}</option>
                ))}
            </select>
            <button
              disabled={!ready}
              onClick={() => run(() => exportBook(s, r))}
            >
              Скачать Excel
            </button>
          </div>
        )}
        <p role="status">{busy ? "Обработка…" : msg}</p>
        {incomplete && (
          <p className={css.warn}>
            Неполный период. Самый короткий принятый отчёт заканчивается{" "}
            {Math.min(...s.coverage)} числа. Итоги предварительные.
          </p>
        )}
        {r.missing.length > 0 && (
          <p className={css.warn}>
            Укажите ставки на вкладке «Тарификация» для операций{" "}
            {r.missing.join(", ")}.
          </p>
        )}
        {tab === 2 && (
          <>
            <p>
              Загрузите вместе все накопительные CSV за один месяц с 1-го числа.
              Импорт заменяет текущий расчёт и сверку, ставки сохраняются до
              перезагрузки.
            </p>
            <label className={css.load}>
              Выбрать отчёты WMS　
              <input
                type="file"
                multiple
                accept=".csv"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  e.target.value = "";
                  if (files.length) void run(() => upload(files));
                }}
              />
            </label>
            <p>
              По каждой операции берётся самый длинный период. При равенстве
              выбирается последний изменённый файл. Проверьте комплектность
              перед оплатой.
            </p>
            <Table rows={s.log} />
          </>
        )}
        {tab === 1 && (
          <>
            <p>
              Сум за единицу. Проверьте соответствие операций возвратам ФБС. Для
              сортировки подтвердите, что единица WMS соответствует одному
              заказу по КП.
            </p>
            <div className={css.scroll}>
              <table>
                <thead>
                  <tr>
                    {[
                      "Операция",
                      "Единица",
                      "На руки",
                      "Без НДС × 1,43",
                      "С НДС × 1,12",
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {names.map((o, i) => {
                    const v = tariff(s.rates[i]);
                    return (
                      <tr key={o}>
                        <td>{o}</td>
                        <td>
                          {
                            ["Ячейка", "Товар", "Заказ", "Единица", "Единица"][
                              i
                            ]
                          }
                        </td>
                        <td>
                          <input
                            aria-label={o}
                            inputMode="decimal"
                            value={s.rates[i]}
                            placeholder="Не задана"
                            onChange={(e) =>
                              set({
                                ...s,
                                rates: s.rates.map((x, k) =>
                                  i === k ? e.target.value : x,
                                ),
                              })
                            }
                          />
                        </td>
                        <td>{v ? fmt(v * 1.43) : "—"}</td>
                        <td>{v ? fmt(v * 1.43 * 1.12) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button onClick={() => set({ ...s, rates: defaults })}>
              Вернуть ставки образца
            </button>
            <p>
              Тарифы входят в архив периода. Пустые или некорректные ставки
              блокируют начисления по активным операциям.
            </p>
          </>
        )}
        {(tab === 0 || tab === 3) && !s.month && (
          <button onClick={() => go(2)}>Загрузить CSV</button>
        )}
        {s.month && (tab === 0 || tab === 3) && (
          <>
            <div className={css.stats}>
              {[
                ["Период", r.label],
                ["Сотрудники", r.people.length],
                ["На руки, сум", ready ? fmt(r.total) : "—"],
                ["Без НДС, сум", ready ? fmt(r.total * 1.43) : "—"],
              ].map(([k, v]) => (
                <div key={k}>
                  {k}
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
            {!r.people.length && <p>За эти даты нет выработки.</p>}
          </>
        )}
        {tab === 0 && !!r.people.length && (
          <>
            <input
              aria-label="Поиск"
              placeholder="ФИО или ID"
              value={q}
              onChange={(e) => find(e.target.value)}
            />{" "}
            Показано {subset.length}. Итоги и Excel включают всех сотрудников
            периода.
            <div className={css.scroll}>
              <table>
                <thead>
                  <tr>
                    <th>ФИО / ID</th>
                    {r.groups.map((g) => (
                      <th key={g.i} colSpan={g.dates.length + 1}>
                        {g.name} · {g.rate ? fmt(g.rate) : "—"}
                      </th>
                    ))}
                    {["На руки", "Без НДС"].map((v) => (
                      <th key={v} colSpan={r.groups.length + 1}>
                        {v}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Даты</td>
                    {r.groups.flatMap((g) => [
                      ...g.dates.map((d) => (
                        <td key={g.i + "-" + d}>
                          {pad(d)}.{s.month.slice(0, 2)}
                        </td>
                      )),
                      <td key={g.i}>Итого</td>,
                    ])}
                    {[1, 2].flatMap((m) => [
                      ...r.groups.map((g) => (
                        <td key={m + "-" + g.i}>{g.name}</td>
                      )),
                      <td key={m}>Всего</td>,
                    ])}
                  </tr>
                  {[...subset, null].map((p) => {
                    const rows = p ? [p] : r.people;
                    return (
                      <tr
                        key={p?.id ?? "total"}
                        className={p ? undefined : css.total}
                      >
                        <td>{p ? p.name + " / " + p.id : "ИТОГО"}</td>
                        {r.groups.flatMap((g, i) => [
                          ...g.dates.map((d) => (
                            <td key={g.i + "-" + d}>
                              {sum(rows.map((x) => x.days[g.i + ":" + d] || 0))}
                            </td>
                          )),
                          <td key={g.i}>{sum(rows.map((x) => x.qty[i]))}</td>,
                        ])}
                        {[1, 1.43].flatMap((m) => [
                          ...r.groups.map((g, i) => (
                            <td key={m + "-" + i}>
                              {g.rate
                                ? fmt(sum(rows.map((x) => x.pay[i])) * m)
                                : "—"}
                            </td>
                          )),
                          <td key={m}>
                            {ready ? fmt(sum(rows.map((x) => x.net)) * m) : "—"}
                          </td>,
                        ])}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <details>
              <summary>Данные WMS по дням</summary>
              <button onClick={() => downloadCsv(daily, r.label)}>
                Скачать CSV
              </button>
              <Table rows={daily} />
            </details>
          </>
        )}
        {tab === 3 && s.month && (
          <>
            <p>
              Выберите Excel с листом «Расчет» за тот же период. Сопоставление
              по ФИО. В образце нет года в заголовках дат. При изменении периода
              загрузите Excel заново.
            </p>
            <input
              type="file"
              accept=".xlsx"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file)
                  void run(async () => {
                    set({ ...s, manual: [], source: "" });
                    const manual = await readManual(file, s);
                    set({ ...s, manual, source: file.name });
                  });
              }}
            />
            {s.source && !r.missing.length && (
              <>
                <p>
                  {s.source} • Расхождений{" "}
                  {r.check.filter((x) => x[4] !== "Совпадает").length} • Excel
                  минус WMS{" "}
                  <b>{fmt(sum(s.manual.map((a) => a.amount)) - r.total)} сум</b>
                </p>
                <Table
                  rows={[
                    [
                      "ФИО",
                      "Excel",
                      "WMS",
                      "Разница, сум",
                      "Расхождения по дням",
                    ],
                    ...r.check,
                  ]}
                />
              </>
            )}
            <Table rows={s.log} />
          </>
        )}
        {tab === 4 && (
          <>
            <p>
              Архив хранится в этом браузере для вашей учётной записи. Очистка
              данных сайта удалит архив. Сохраните Excel отдельно. Пароль
              восстановить нельзя.
            </p>
            <input
              type="password"
              autoComplete="new-password"
              placeholder="Пароль от 8 символов"
              value={pass}
              onChange={(e) => pw(e.target.value)}
            />
            <button
              disabled={!r.people.length}
              onClick={() =>
                run(async () => {
                  await save(user, pass, s, r.label);
                  refresh(list(user));
                  pw("");
                  say("Период сохранён");
                })
              }
            >
              Сохранить период
            </button>
            <p>Открытие заменит текущие данные и ставки.</p>
            {items.map((id) => (
              <div key={id}>
                {id.split(user + ":").pop()}{" "}
                <button
                  onClick={() =>
                    run(async () => {
                      const a = await restore(id, pass);
                      report(a);
                      set(a);
                      go(0);
                      pw("");
                      find("");
                    })
                  }
                >
                  Открыть
                </button>
              </div>
            ))}
          </>
        )}
      </fieldset>
    </section>
  );
}
