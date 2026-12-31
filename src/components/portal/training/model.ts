import { createClient } from "@/lib/supabase/client";
import type { Json } from "@/lib/supabase/database.types";
import type { PortalRole } from "@/lib/auth/roles";
import type { PortalPage } from "@/lib/portal/types";
export type Step = {
  target: string;
  text: string;
  page?: PortalPage;
  edit?: PortalPage;
  media?: string;
  action?: "click" | "input" | "select";
  value?: string;
};
export type Progress = {
  status: "active" | "skip" | "later" | "done";
  index: number;
  started: string;
  ended?: string;
  seconds: number;
  percent: number;
  skipped: number;
  seen: string[];
  errors: string[];
  version: number;
  route?: string[];
};
export type Course = {
  id: string;
  title: string;
  page?: PortalPage;
  roles: PortalRole[];
  enabled: boolean;
  auto: boolean;
  required?: boolean;
  version: number;
  steps: Step[];
  state?: Progress;
};
export async function rpc<T>(op: string, payload: unknown = {}) {
  const { data, error } = await createClient().rpc("portal_training", {
    op,
    payload: payload as Json,
  });
  if (error) throw error;
  return data as T;
}
export function key(s: Step) {
  // Do not persist instruction text or personal field values in progress.
  let h = 0;
  for (const c of [
    s.page,
    s.target,
    s.edit,
    s.text,
    s.action,
    s.value,
    s.media,
  ].join("|"))
    h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return String(h);
}
export function pending(c: Course) {
  const p = c.state;
  if (!p) return c.steps;
  if (!Array.isArray(p.seen)) return [];
  return c.steps.filter((s) => !p.seen.includes(key(s)));
}
export function explain(label: string) {
  const hints: [RegExp, string][] = [
    [
      /плотность таблиц/i,
      "Переключает обычную и компактную высоту строк. В компактном режиме на экране помещается больше записей.",
    ],
    [
      /аналитика лавки/i,
      "Открывает карту. Найдите нужный район или адрес и сравните данные по объектам.",
    ],
    [
      /прогнозирование потребности/i,
      "Открывает расчёт будущей потребности. Сверьте даты и исходные данные перед расчётом.",
    ],
    [
      /лист отчёта/i,
      "Выберите месяц или лист с исходными данными. Таблица покажет строки выбранного листа.",
    ],
    [
      /пустые строки/i,
      "Переключает видимость строк без значений. Данные отчёта сохраняются.",
    ],
    [
      /предыдущая неделя/i,
      "Сдвигает таблицу на семь дней назад. Выбранные фильтры сохраняются.",
    ],
    [
      /текущая неделя/i,
      "Возвращает таблицу к неделе, на которую приходится сегодняшний день.",
    ],
    [
      /следующая неделя/i,
      "Сдвигает таблицу на семь дней вперёд для проверки будущих смен.",
    ],
    [
      /^архив$/i,
      "Показывает записи, которые больше не входят в активный список.",
    ],
    [/^далее$/i, "Показывает следующую страницу списка."],
    [
      /повторить/i,
      "Повторно запрашивает данные, которые не удалось загрузить.",
    ],
    [
      /удал|убрать/i,
      "Убирает выбранную запись. Проверьте выбор заранее — действие может быть необратимым.",
    ],
    [
      /сброс|очист/i,
      "Очищает выбранные значения и возвращает начальные параметры.",
    ],
    [
      /поиск|найти/i,
      "Введите часть названия, чтобы сузить список результатов.",
    ],
    [
      /фильтр/i,
      "Задайте условия, чтобы оставить в списке только подходящие записи.",
    ],
    [
      /измен|редакт/i,
      "Открывает поля записи. Исправьте нужные значения и проверьте их перед сохранением.",
    ],
    [
      /созда|добав|новый/i,
      "Начинает добавление записи. Заполните обязательные поля и проверьте данные перед сохранением.",
    ],
    [
      /сохран|примен/i,
      "Применяет введённые значения. Проверьте их перед нажатием.",
    ],
    [
      /скач|экспорт|выгруз/i,
      "Скачивает файл с данными. Проверьте период и фильтры перед выгрузкой.",
    ],
    [
      /импорт|загруз/i,
      "Используйте для загрузки данных. Перед подтверждением проверьте содержимое файла.",
    ],
    [
      /назад|отмена|закры/i,
      "Возвращает к предыдущему экрану. Несохранённые изменения могут потеряться.",
    ],
    [/дополн|ещё/i, "Открывает список дополнительных действий."],
    [
      /дата|дату|период|месяц/i,
      "Выберите дату или период, за который нужны данные.",
    ],
    [
      /статус/i,
      "Показывает этап работы с записью. Проверьте текущий этап перед изменением.",
    ],
    [/обнов/i, "Запрашивает актуальные данные для текущего экрана."],
    [/сортир/i, "Меняет порядок строк по выбранному столбцу."],
  ];
  return hints.find(([pattern]) => pattern.test(label))?.[1];
}
export const selector =
  'button,a[href],input,select,textarea,[role="button"],[role="tab"],[data-guide]';
export function labelOf(el: HTMLElement) {
  return (
    el.getAttribute("aria-label") ||
    el.title ||
    el.getAttribute("placeholder") ||
    el.innerText ||
    ""
  )
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 90);
}
export function visible(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  return (
    r.width > 0 &&
    r.height > 0 &&
    r.right > 0 &&
    r.left < innerWidth &&
    getComputedStyle(el).visibility !== "hidden" &&
    !el.matches(":disabled")
  );
}
export function targetOf(el: HTMLElement) {
  return el.dataset.guide || "label:" + labelOf(el);
}
export function findTarget(target: string) {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).find(
    (el) => !el.closest("dialog") && targetOf(el) === target && visible(el),
  );
}
export function describe(el: HTMLElement) {
  const label = labelOf(el);
  return (
    explain(label) ||
    (el.matches("input,textarea")
      ? "Введите значение в это поле."
      : el.matches("select")
        ? "Выберите одно значение из списка."
        : el.matches("a")
          ? "Открывает связанную страницу или документ."
          : "Выберите «" + label + "», чтобы перейти к этой функции.")
  );
}
