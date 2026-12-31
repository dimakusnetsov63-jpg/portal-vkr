import {
  useEffect,
  useRef,
  useState,
  useMemo,
  useCallback,
  lazy,
  Suspense,
} from "react";
import { usePortal } from "../context/PortalContext";
import { NAV_ITEMS } from "@/lib/portal/constants";
import { Layer } from "./Layer";
import {
  rpc,
  key,
  pending,
  explain,
  labelOf,
  targetOf,
  describe,
  visible,
  type Course,
  type Step,
  type Progress,
} from "./model";
import css from "./training.module.css";
const Admin = lazy(() => import("./Admin"));
type Mode =
  | "idle"
  | "help"
  | "welcome"
  | "run"
  | "done"
  | "inspect"
  | "info"
  | "manual"
  | "news"
  | "admin";
type Run = { course: Course; steps: Step[]; p: Progress; preview: boolean };
function controls() {
  const items = new Map<string, Step>();
  document
    .querySelectorAll<HTMLElement>(
      "main button,main input,main select,main [role=tab],[data-guide=action]",
    )
    .forEach((el) => {
      if (el.dataset.guide?.endsWith("-new")) return;
      const label = labelOf(el),
        text = explain(label);
      if (!text || !label || items.has(text) || !visible(el)) return;
      items.set(text, { target: targetOf(el), text: label + " — " + text });
    });
  return [...items.values()];
}
export default function Training() {
  const {
    currentUser,
    activePage,
    can,
    canEdit,
    isVisible,
    goto,
    openMobileSidebar,
    closeMobileSidebar,
  } = usePortal();
  const [courses, setCourses] = useState<Course[]>([]);
  const [mode, setMode] = useState<Mode>("idle");
  const [run, setRun] = useState<Run>();
  const [info, setInfo] = useState<Step>();
  const [failed, setFailed] = useState(false);
  const asked = useRef(new Set<string>());
  const queue = useRef(Promise.resolve());
  const tick = useRef(0);
  const manager = can("users") && ["admin", "head"].includes(currentUser.role);
  const admin = manager && currentUser.role === "admin" && canEdit("users");
  const load = useCallback(async () => {
    try {
      const data = await rpc<Course[]>("load");
      setCourses(data.filter((c) => c.steps?.length));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load, currentUser]);
  const catalog = useMemo(() => {
    const list = courses.filter(
      (c) =>
        !c.page ||
        (can(c.page) && (isVisible(c.page) || c.page === activePage)),
    );
    return list
      .map((c) => {
        const steps = c.steps.filter(
          (s) =>
            (!s.page || (can(s.page) && isVisible(s.page))) &&
            (!s.edit || canEdit(s.edit)) &&
            (s.target !== "search" || innerWidth > 860),
        );
        if (c.id === "intro")
          for (const { id, label } of NAV_ITEMS) {
            if (!can(id) || !isVisible(id)) continue;
            const section = list.find((x) => x.id === "section-" + id);
            if (section)
              steps.push({
                target: "nav-" + id,
                text: label + ". " + section.steps[0].text,
              });
          }
        return { ...c, steps };
      })
      .filter((c) => c.steps.length);
  }, [courses, can, canEdit, isVisible, activePage]);
  const intro = catalog.find((c) => c.id === "intro");
  const local = catalog.filter((c) => c.page === activePage);
  function save(course: Course, p: Progress) {
    setCourses((old) =>
      old.map((c) => (c.id === course.id ? { ...c, state: p } : c)),
    );
    queue.current = queue.current
      .then(async () => {
        await rpc("save", { id: course.id, version: course.version, state: p });
      })
      .catch(() => setFailed(true));
  }
  function start(
    course: Course,
    kind: "auto" | "again" | "resume" | "preview" = "again",
  ) {
    const prior = course.state;
    const resume =
      (kind === "resume" || kind === "auto") &&
      prior?.version === course.version &&
      ["later", "active"].includes(prior.status);
    let steps = kind === "auto" ? pending(course) : course.steps;
    if (resume && prior.route)
      steps = prior.route
        .map((id) => course.steps.find((s) => key(s) === id))
        .filter((s): s is Step => !!s);
    if (
      course.id === "section-" + activePage &&
      kind !== "preview" &&
      (resume || !prior || kind !== "auto")
    )
      steps = [
        ...steps,
        ...controls().filter(
          (extra) => !course.steps.some((s) => s.target === extra.target),
        ),
      ];
    if (!steps.length) steps = course.steps;
    const p: Progress = resume
      ? {
          ...prior,
          status: "active",
          index: Math.min(prior.index, steps.length - 1),
        }
      : {
          status: "active",
          version: course.version,
          index: 0,
          seconds: 0,
          started: new Date().toISOString(),
          skipped: 0,
          percent: 0,
          errors: [],
          seen: kind === "auto" ? (prior?.seen ?? []) : [],
          route: steps.map(key),
        };
    const preview = kind === "preview";
    setRun({ course, p, steps, preview });
    tick.current = performance.now();
    if (!preview) asked.current.add(course.id);
    if (kind === "auto") setMode("welcome");
    else {
      setMode("run");
      if (!preview) save(course, p);
    }
  }
  useEffect(() => {
    if (mode !== "idle" || !catalog.length) return;
    const next = [
      intro,
      ...local,
      ...catalog.filter((c) => !c.page && c.id !== "intro"),
    ].find(
      (c) =>
        c?.auto &&
        !asked.current.has(c.id) &&
        (c.state?.status === "active" ||
          c.state?.status === "later" ||
          pending(c).length),
    );
    if (!next) return;
    const timer = setTimeout(() => start(next, "auto"), 650);
    return () => clearTimeout(timer);
  });
  const step = run?.steps[run.p.index];
  const page = step?.page || run?.course.page;
  useEffect(() => {
    if (mode === "run" && page && page !== activePage && can(page)) goto(page);
  }, [mode, page, activePage, can, goto]);
  function close() {
    setMode(run?.preview && mode === "run" ? "admin" : "idle");
  }
  function move(
    action: "later" | "skip" | "next" | "back" | "pass" | "missing" | "begin",
  ) {
    if (!run || !step) return;
    const { course, steps, preview } = run;
    const p = { ...run.p };
    const now = performance.now();
    if (mode === "run")
      p.seconds =
        Math.round((p.seconds + (now - tick.current) / 1000) * 10) / 10;
    tick.current = now;
    if (action === "later" || action === "skip") {
      if (!preview) {
        p.status = action;
        if (action === "skip") {
          p.skipped += steps.length - p.index;
          p.ended = new Date().toISOString();
          p.seen = Array.from(new Set([...p.seen, ...steps.map(key)]));
        }
        save(course, p);
      }
      close();
      return;
    }
    if (action === "back") p.index = Math.max(0, p.index - 1);
    else if (action !== "begin") {
      if (action !== "next") p.skipped++;
      if (action === "missing")
        p.errors = [
          ...p.errors,
          step.target.startsWith("label:")
            ? "Шаг " + (p.index + 1)
            : step.target,
        ];
      p.seen = Array.from(new Set([...p.seen, key(step)]));
      p.index++;
    }
    p.percent = Math.round((p.index / steps.length) * 100);
    if (p.index === steps.length) {
      p.status = "done";
      p.ended = new Date().toISOString();
      setMode(preview ? "admin" : "done");
    } else setMode("run");
    setRun({ ...run, p });
    if (!preview) save(course, p);
  }
  const missing = useCallback(() => move("missing"), [run]); // eslint-disable-line react-hooks/exhaustive-deps
  const x = (
    <button className={css.link} aria-label="Закрыть" onClick={close}>
      ✕
    </button>
  );
  const skip = run && !run.course.required && (
    <button className={css.link} onClick={() => move("skip")}>
      Пропустить обучение
    </button>
  );
  const later = (
    <button className={css.link} onClick={() => move("later")}>
      Пройти позже
    </button>
  );
  const target = step?.target;
  const showMenu =
    mode === "run" && target?.startsWith("nav-") && innerWidth <= 860;
  useEffect(() => {
    if (!showMenu) return;
    openMobileSidebar();
    return closeMobileSidebar;
  }, [showMenu, openMobileSidebar, closeMobileSidebar]);
  const resume =
    run &&
    run.course.state?.version === run.course.version &&
    ["active", "later"].includes(run.course.state?.status || "");
  const update = run?.course.state && !resume;
  return (
    <>
      <button
        className={css.help}
        data-guide="help"
        aria-label="Помощь"
        onClick={() => setMode("help")}
      >
        ? <span>Помощь</span>
      </button>
      {mode === "help" && (
        <Layer close={close}>
          <div className={css.bar}>
            <h2>Помощь</h2>
            {x}
          </div>
          {failed && (
            <p role="alert">
              Не удалось загрузить или сохранить обучение.{" "}
              <button onClick={load}>Повторить</button>
            </p>
          )}
          <div className={css.menu}>
            {catalog
              .filter((c) =>
                ["active", "later"].includes(c.state?.status || ""),
              )
              .map((c) => (
                <button key={c.id} onClick={() => start(c, "resume")}>
                  Продолжить · {c.title} ({c.state?.percent}%)
                </button>
              ))}
            {intro && (
              <button className={css.primary} onClick={() => start(intro)}>
                Пройти обучение заново
              </button>
            )}
            {local.map((c) => (
              <button key={c.id} onClick={() => start(c)}>
                Обучение по разделу · {c.title}
              </button>
            ))}
            <button onClick={() => setMode("inspect")}>
              Включить режим подсказок «Что это?»
            </button>
            <button onClick={() => setMode("manual")}>
              Посмотреть инструкции
            </button>
            <button onClick={() => setMode("news")}>
              Что нового на портале
            </button>
            {catalog
              .filter((c) => !c.page && c.id !== "intro")
              .map((c) => (
                <button key={c.id} onClick={() => start(c)}>
                  {c.title}
                </button>
              ))}
            {manager && (
              <button onClick={() => setMode("admin")}>
                {admin ? "Управление обучением" : "Статистика обучения"}
              </button>
            )}
          </div>
        </Layer>
      )}
      {mode === "inspect" && (
        <Layer
          key="inspect"
          close={close}
          pick={(el) => {
            const id = targetOf(el);
            const s = [...local, ...catalog.filter((c) => !c.page)]
              .flatMap((c) => c.steps)
              .find(
                (s) => s.target === id && (!s.page || s.page === activePage),
              );
            setInfo(s || { target: id, text: describe(el) });
            setMode("info");
          }}
        >
          {" "}
        </Layer>
      )}
      {mode === "info" && info && (
        <Layer close={close} target={info.target}>
          <div className={css.bar}>
            <b>Что это?</b>
            {x}
          </div>
          <p>{info.text}</p>
          <button onClick={() => setMode("inspect")}>
            Выбрать другой элемент
          </button>
        </Layer>
      )}
      {(mode === "manual" || mode === "news") && (
        <Layer close={close}>
          <div className={css.bar}>
            <h2>{mode === "manual" ? "Инструкции" : "Что нового"}</h2>
            {x}
          </div>
          {mode === "news" && !catalog.some((c) => pending(c).length) && (
            <p>Новых инструкций пока нет.</p>
          )}
          {catalog
            .filter((c) => mode === "manual" || pending(c).length)
            .map((c) => (
              <details key={c.id}>
                <summary>
                  {c.title} · v{c.version}
                </summary>
                {(mode === "news" ? pending(c) : c.steps).map((s, i) => (
                  <p key={i}>{s.text}</p>
                ))}
                <button
                  onClick={() => start(c, mode === "news" ? "auto" : "again")}
                >
                  Пройти
                </button>
              </details>
            ))}
        </Layer>
      )}
      {mode === "welcome" && run && (
        <Layer close={() => move("later")}>
          <h2>
            {resume
              ? "Продолжить обучение?"
              : update
                ? "🚀 На портале появились новые возможности!"
                : run.course.id === "intro"
                  ? "Добро пожаловать на портал! 👋"
                  : run.course.title}
          </h2>
          <p>
            {resume
              ? run.course.title + " · " + run.course.state?.percent + "%"
              : update
                ? "Покажем, как пользоваться новыми функциями."
                : run.course.id === "intro"
                  ? "Давайте познакомимся с возможностями системы. Мы покажем, какие разделы вам доступны, для чего они нужны и как пользоваться основными функциями. Обучение займёт несколько минут."
                  : run.steps[0].text}
          </p>
          {run.course.required && <b>Обязательное обучение</b>}
          <div className={css.row}>
            <button className={css.primary} onClick={() => move("begin")}>
              {resume
                ? "Продолжить"
                : update
                  ? "Посмотреть изменения"
                  : "Начать обучение"}
            </button>
            {later}
            {skip}
          </div>
        </Layer>
      )}
      {mode === "run" && run && step && (
        <Layer
          key={run.p.index}
          target={
            step.action || (page && page !== activePage) ? undefined : target
          }
          missing={missing}
          close={() => move("later")}
        >
          <div className={css.bar}>
            Шаг {run.p.index + 1} из {run.steps.length}
            <button
              aria-label="Закрыть"
              className={css.link}
              onClick={() => move("later")}
            >
              ✕
            </button>
          </div>
          <progress value={run.p.index + 1} max={run.steps.length} />
          <h2>{step.action ? "Практика · деморежим" : run.course.title}</h2>
          <p>{step.text}</p>
          {step.media?.startsWith("https://") &&
            (/\.(mp4|webm)(\?|$)/i.test(step.media) ? (
              <video controls src={step.media} />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element -- External tutorial assets use a runtime URL. */
              <img
                alt="Иллюстрация шага"
                referrerPolicy="no-referrer"
                src={step.media}
              />
            ))}
          {step.action && <Practice step={step} done={() => move("next")} />}
          <div className={css.bar}>
            <button
              data-back
              disabled={!run.p.index}
              onClick={() => move("back")}
            >
              Назад
            </button>
            {!step.action && (
              <button
                data-next
                className={css.primary}
                onClick={() => move("next")}
              >
                {run.p.index + 1 === run.steps.length ? "Завершить" : "Далее →"}
              </button>
            )}
          </div>
          <div className={css.row}>
            {!run.course.required && (
              <button className={css.link} onClick={() => move("pass")}>
                Пропустить шаг
              </button>
            )}
            {later}
            <button
              className={css.link}
              onClick={() =>
                start(run.course, run.preview ? "preview" : "again")
              }
            >
              Начать заново
            </button>
            {skip}
          </div>
        </Layer>
      )}
      {mode === "done" && (
        <Layer close={close}>
          <h2>🎉 Поздравляем! Обучение завершено!</h2>
          <p>
            Вы познакомились с возможностями портала. Если возникнут вопросы, вы
            всегда можете повторно пройти обучение через кнопку «Помощь».
          </p>
          <button className={css.primary} onClick={close}>
            Приступить к работе
          </button>
        </Layer>
      )}
      {manager && (
        <Suspense fallback={null}>
          <Admin
            active={mode === "admin"}
            admin={admin}
            close={close}
            preview={(c) => start(c, "preview")}
            reload={load}
          />
        </Suspense>
      )}
    </>
  );
}
function Practice({ step, done }: { step: Step; done: () => void }) {
  const [value, setValue] = useState("");
  return (
    <fieldset>
      <legend>Данные не сохраняются</legend>
      {step.action === "click" ? (
        <button className={css.primary} onClick={done}>
          {step.value}
        </button>
      ) : step.action === "select" ? (
        <select
          aria-label="Учебный выбор"
          defaultValue=""
          onChange={(e) => {
            if (e.target.value === step.value) done();
          }}
        >
          <option value="">Выберите вариант</option>
          <option>{step.value}</option>
        </select>
      ) : (
        <>
          <input
            aria-label="Учебный ввод"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button
            disabled={
              value.trim().toLowerCase() !== step.value?.trim().toLowerCase()
            }
            onClick={done}
          >
            Проверить
          </button>
        </>
      )}
    </fieldset>
  );
}
