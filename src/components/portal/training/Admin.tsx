import { useEffect, useState } from "react";
import { PORTAL_ROLES, ROLE_LABELS, type PortalRole } from "@/lib/auth/roles";
import { NAV_ITEMS, PAGE_TITLES } from "@/lib/portal/constants";
import type { PortalPage } from "@/lib/portal/types";
import { usePortal } from "../context/PortalContext";
import { rpc, targetOf, type Course, type Step, type Progress } from "./model";
import { Layer } from "./Layer";
import css from "./training.module.css";
type Row = {
  name: string;
  role: PortalRole;
  department?: string;
  user: string;
  id: string;
  title: string;
  page?: PortalPage;
  state?: Progress;
};
const statuses = {
  done: "Завершено",
  active: "В процессе",
  skip: "Пропущено",
  later: "Отложено",
};
const blank: Step = { target: "title", text: "" };
const fresh = (): Course => ({
  id: crypto.getRandomValues(new Uint32Array(4)).join("-"),
  version: 0,
  title: "",
  enabled: true,
  auto: false,
  steps: [blank],
  roles: [],
});
const columns = [
  "Сотрудник",
  "Роль",
  "Подразделение",
  "Раздел",
  "Курс",
  "Статус",
  "%",
  "Пропущено",
  "Секунды",
  "Не найдены",
  "Начало",
  "Завершение",
];
function cells(r: Row) {
  const p = r.state;
  return [
    r.name,
    ROLE_LABELS[r.role],
    r.department || "Не указано",
    r.page ? PAGE_TITLES[r.page] : "Общий",
    r.title,
    p ? statuses[p.status] : "Не начато",
    Number(p?.percent) || 0,
    Number(p?.skipped) || 0,
    Number(p?.seconds) || 0,
    Array.isArray(p?.errors) ? p.errors.join(", ") : "",
    String(p?.started || ""),
    String(p?.ended || ""),
  ];
}
async function download(rows: Row[]) {
  const { Workbook } = await import("exceljs");
  const book = new Workbook(),
    sheet = book.addWorksheet("Обучение");
  sheet.addRow(columns);
  rows.forEach((r) => sheet.addRow(cells(r)));
  sheet.columns.forEach((c) => (c.width = 24));
  sheet.getRow(1).font = { bold: true };
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]));
  link.download = "Обучение.xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
function summary(rows: Row[]) {
  const done = rows.filter((r) => r.state?.status === "done");
  const percent = Math.round(
    rows.reduce((n, r) => n + (Number(r.state?.percent) || 0), 0) /
      Math.max(1, rows.length),
  );
  return (
    rows.length +
    " назначений · средний прогресс " +
    percent +
    "% · завершено " +
    done.length +
    " · пропущено шагов " +
    rows.reduce((n, r) => n + (Number(r.state?.skipped) || 0), 0) +
    " · среднее время завершённых " +
    Math.round(
      done.reduce((n, r) => n + (Number(r.state?.seconds) || 0), 0) /
        Math.max(1, done.length),
    ) +
    " с"
  );
}
export default function Admin({
  active,
  admin,
  close,
  preview,
  reload,
}: {
  active: boolean;
  admin: boolean;
  close: () => void;
  preview: (c: Course) => void;
  reload: () => Promise<void>;
}) {
  const { activePage, goto, can } = usePortal();
  const [list, setList] = useState<Course[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [draft, setDraft] = useState<Course>(fresh);
  const [report, setReport] = useState(!admin);
  const [pick, setPick] = useState<number>();
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (!active) return;
    let alive = true;
    Promise.all([admin ? rpc<Course[]>("list") : [], rpc<Row[]>("report")])
      .then(([courses, results]) => {
        if (alive) {
          setList(courses);
          setRows(results);
        }
      })
      .catch(() => {
        if (alive) setMessage("Не удалось загрузить данные");
      });
    return () => {
      alive = false;
    };
  }, [active, admin]);
  if (!active) return null;
  async function change(op: string, body: unknown) {
    try {
      await rpc(op, body);
      if (op === "publish") {
        const courses = await rpc<Course[]>("list");
        setList(courses);
        setDraft(courses.find((c) => c.id === draft.id)!);
      }
      await reload();
      setRows(await rpc<Row[]>("report"));
      setMessage("Изменения сохранены");
    } catch {
      setMessage("Ошибка сохранения. Проверьте права и актуальность версии.");
    }
  }
  function edit(patch: Partial<Course>) {
    setMessage("");
    setDraft({ ...draft, ...patch });
  }
  function patch(i: number, s: Partial<Step>) {
    edit({
      steps: draft.steps.map((item, j) => (i === j ? { ...item, ...s } : item)),
    });
  }
  function shift(i: number, by: number) {
    const steps = [...draft.steps];
    steps.splice(i + by, 0, ...steps.splice(i, 1));
    edit({ steps });
  }
  if (pick !== undefined)
    return (
      <Layer
        key="pick"
        close={() => setPick(undefined)}
        pick={(el) => {
          const target = targetOf(el);
          if (target === "label:") {
            setMessage("Элемент без подписи. Выберите другой.");
          } else patch(pick, { target, page: activePage });
          setPick(undefined);
        }}
      >
        {" "}
      </Layer>
    );
  const pages = NAV_ITEMS.filter((x) => can(x.id)).map((x) => (
    <option key={x.id} value={x.id}>
      {x.label}
    </option>
  ));
  const valid =
    draft.title.trim() &&
    draft.steps.length &&
    draft.steps.every(
      (s) =>
        s.text.trim() &&
        (s.action ? s.value?.trim() : s.target.trim()) &&
        (!s.media || s.media.startsWith("https://")),
    );
  const shown = rows.filter((r) =>
    cells(r).join(" ").toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <Layer wide close={close}>
      <div className={css.bar}>
        <h2>{admin ? "Управление обучением" : "Статистика обучения"}</h2>
        <button onClick={close}>Закрыть</button>
      </div>
      {admin && (
        <div className={css.row}>
          <button onClick={() => setReport(false)}>Сценарии</button>
          <button onClick={() => setReport(true)}>Статистика</button>
        </div>
      )}
      <strong role="status">{message}</strong>
      {report ? (
        <>
          <div className={css.row}>
            <input
              placeholder="Поиск по отчёту"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <button
              onClick={() =>
                download(shown).catch(() =>
                  setMessage("Не удалось создать файл"),
                )
              }
            >
              Скачать Excel
            </button>
          </div>
          <p>{summary(shown)}</p>
          {["Подразделения", "Разделы"].map((title, i) => {
            const group = (r: Row) => String(cells(r)[i + 2]);
            return (
              <details key={title}>
                <summary>{title}</summary>
                {[...new Set(shown.map(group))].map((g) => (
                  <p key={g}>
                    {g} · {summary(shown.filter((r) => group(r) === g))}
                  </p>
                ))}
              </details>
            );
          })}
          <div style={{ overflow: "auto" }}>
            <table>
              <thead>
                <tr>
                  {admin && <th>Действия</th>}
                  {columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id + r.user}>
                    {admin && (
                      <td>
                        <button
                          onClick={() => {
                            if (
                              confirm(
                                "Сбросить прогресс «" +
                                  r.title +
                                  "» для " +
                                  r.name +
                                  "?",
                              )
                            )
                              void change("reset", { user: r.user, id: r.id });
                          }}
                        >
                          Сбросить
                        </button>
                        <button
                          onClick={() => {
                            const department = prompt(
                              "Подразделение · " + r.name,
                              r.department || "",
                            );
                            if (department !== null)
                              void change("department", {
                                user: r.user,
                                department,
                              });
                          }}
                        >
                          Подразделение
                        </button>
                      </td>
                    )}
                    {cells(r).map((v, i) => (
                      <td key={i}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        admin && (
          <>
            <div className={css.row}>
              <select
                aria-label="Сценарий"
                value={draft.version ? draft.id : ""}
                onChange={(e) => {
                  setMessage("");
                  setDraft(
                    list.find((c) => c.id === e.target.value) || fresh(),
                  );
                }}
              >
                <option value="">Новый сценарий</option>
                {list.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} · v{c.version}
                  </option>
                ))}
              </select>
              <input
                placeholder="Название сценария"
                value={draft.title}
                onChange={(e) => edit({ title: e.target.value })}
              />
              <select
                aria-label="Где запускать"
                value={draft.page || ""}
                onChange={(e) =>
                  edit({ page: (e.target.value as PortalPage) || undefined })
                }
              >
                <option value="">При входе</option>
                {pages}
              </select>
            </div>
            <div className={css.row}>
              {(["enabled", "auto", "required"] as const).map((name, i) => (
                <label key={name}>
                  <input
                    type="checkbox"
                    checked={!!draft[name]}
                    onChange={(e) => edit({ [name]: e.target.checked })}
                  />{" "}
                  {["Включено", "Автозапуск", "Обязательно"][i]}
                </label>
              ))}
            </div>
            <details>
              <summary>Роли · {draft.roles.length || "все"}</summary>
              <div className={css.row}>
                {PORTAL_ROLES.map((r) => (
                  <label key={r}>
                    <input
                      type="checkbox"
                      checked={draft.roles.includes(r)}
                      onChange={(e) =>
                        edit({
                          roles: e.target.checked
                            ? [...draft.roles, r]
                            : draft.roles.filter((x) => x !== r),
                        })
                      }
                    />{" "}
                    {ROLE_LABELS[r]}
                  </label>
                ))}
              </div>
            </details>
            {draft.steps.map((s, i) => (
              <fieldset key={i}>
                <legend>Шаг {i + 1}</legend>
                <div className={css.row}>
                  <select
                    aria-label="Тип шага"
                    value={s.action || ""}
                    onChange={(e) =>
                      patch(i, {
                        action: (e.target.value as Step["action"]) || undefined,
                      })
                    }
                  >
                    <option value="">Подсказка</option>
                    <option value="click">Нажатие</option>
                    <option value="input">Ввод</option>
                    <option value="select">Выбор</option>
                  </select>
                  <select
                    aria-label="Страница шага"
                    value={s.page || ""}
                    onChange={(e) =>
                      patch(i, {
                        page: (e.target.value as PortalPage) || undefined,
                      })
                    }
                  >
                    <option value="">Страница сценария</option>
                    {pages}
                  </select>
                  <select
                    aria-label="Право на изменение"
                    value={s.edit || ""}
                    onChange={(e) =>
                      patch(i, {
                        edit: (e.target.value as PortalPage) || undefined,
                      })
                    }
                  >
                    <option value="">Достаточно просмотра</option>
                    {pages.map((p, j) => (
                      <option key={j} value={p.props.value}>
                        Редактирование · {p.props.children}
                      </option>
                    ))}
                  </select>
                  {s.action ? (
                    <input
                      placeholder="Ожидаемый ответ / кнопка"
                      value={s.value || ""}
                      onChange={(e) => patch(i, { value: e.target.value })}
                    />
                  ) : (
                    <>
                      <input
                        aria-label="Элемент"
                        value={s.target}
                        onChange={(e) => patch(i, { target: e.target.value })}
                      />
                      <button
                        onClick={() => {
                          const page = s.page || draft.page;
                          if (page && page !== activePage) goto(page);
                          setPick(i);
                        }}
                      >
                        Выбрать на экране
                      </button>
                    </>
                  )}
                </div>
                <textarea
                  placeholder="Объяснение или задание"
                  value={s.text}
                  onChange={(e) => patch(i, { text: e.target.value })}
                />
                <div className={css.row}>
                  <input
                    placeholder="https://… изображение или MP4"
                    value={s.media || ""}
                    onChange={(e) => patch(i, { media: e.target.value })}
                  />
                  <button disabled={!i} onClick={() => shift(i, -1)}>
                    ↑
                  </button>
                  <button
                    disabled={i === draft.steps.length - 1}
                    onClick={() => shift(i, 1)}
                  >
                    ↓
                  </button>
                  <button
                    onClick={() =>
                      edit({ steps: draft.steps.filter((_, j) => i !== j) })
                    }
                  >
                    Удалить шаг
                  </button>
                </div>
              </fieldset>
            ))}
            <div className={css.row}>
              <button onClick={() => edit({ steps: [...draft.steps, blank] })}>
                Добавить шаг
              </button>
              <button disabled={!valid} onClick={() => preview(draft)}>
                Предпросмотр
              </button>
              <button
                className={css.primary}
                disabled={!valid}
                onClick={() => change("publish", draft)}
              >
                Опубликовать v{draft.version + 1}
              </button>
            </div>
          </>
        )
      )}
    </Layer>
  );
}
