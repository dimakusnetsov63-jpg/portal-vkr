"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  Plus,
  BookOpen,
  PenLine,
} from "lucide-react";
import { Button } from "@/components/portal/ui/Button";
import { CATEGORIES } from "./knowledgeModel";
import { RichField } from "./RichField";
import { RichContent } from "./RichContent";
import {
  editParts,
  movePart,
  newPart,
  readParts,
  writeParts,
  type Draft,
  type Part,
} from "./richMaterial";
import styles from "./MaterialEditor.module.css";

type Props = {
  initial: Draft;
  existing: boolean;
  index: number;
  projects: { id: string; value: string; is_active: boolean }[];
  onSave: (draft: Draft) => Promise<void>;
  onClose: () => void;
};
export default function MaterialEditor({
  initial,
  existing,
  index,
  projects,
  onSave,
  onClose,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(initial);
  const [parts, setParts] = useState(() =>
    editParts(initial).map((part, key) => ({ ...part, key })),
  );
  const nav = useRef<HTMLElement>(null);
  const nextKey = useRef(parts.length);
  const [active, setActive] = useState(index);
  const [preview, setPreview] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const current = parts[active];
  useEffect(() => {
    if (!preview)
      nav.current?.children[active]?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
  }, [active, preview]);
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function close() {
    if (
      !saving &&
      (!dirty || window.confirm("Закрыть без сохранения изменений?"))
    )
      onClose();
  }
  function change(patch: Partial<Draft>) {
    setDirty(true);
    setDraft((old) => ({ ...old, ...patch }));
  }
  function update(patch: Partial<Part>) {
    setDirty(true);
    setParts((old) =>
      old.map((p) => (p.key === current.key ? { ...p, ...patch } : p)),
    );
  }
  function insert(copy: boolean) {
    const item = copy
      ? { ...current, title: current.title + " — копия" }
      : newPart();
    const list = parts.slice();
    list.splice(active + 1, 0, { ...item, key: nextKey.current++ });
    setParts(list);
    setActive(active + 1);
    setDirty(true);
    setPreview(false);
  }
  function move(offset: number) {
    setDirty(true);
    setParts(movePart(parts, active, active + offset));
    setActive(active + offset);
  }
  function remove() {
    if (
      !window.confirm(
        "Удалить раздел «" +
          current.title +
          "» вместе с содержимым? Изменения вступят в силу после сохранения.",
      )
    )
      return;
    setParts(
      parts.length === 1
        ? [{ ...newPart("Общая информация"), key: nextKey.current++ }]
        : parts.filter((p) => p.key !== current.key),
    );
    setActive(Math.max(0, active - 1));
    setDirty(true);
  }
  async function save() {
    if (saving) return;
    if (!draft.title.trim()) {
      setError("Введите название материала.");
      return;
    }
    if (draft.source_url && !draft.source_url.startsWith("https://")) {
      setError("Ссылка на источник должна начинаться с https://");
      return;
    }
    const empty = parts.findIndex((p) => !p.title.trim());
    if (empty >= 0) {
      setActive(empty);
      setPreview(false);
      setError("Введите название раздела.");
      return;
    }
    const body = writeParts(parts);
    if (!readParts(body)) {
      setError("Проверьте ссылки и изображения в материале.");
      return;
    }
    if (new Blob([body]).size > 5 * 1024 * 1024) {
      setError(
        "Материал больше 5 МБ. Уменьшите изображения или разделите материал.",
      );
      return;
    }
    setError("");
    setSaving(true);
    try {
      await onSave({ ...draft, body });
    } catch {
      setError(
        "Сохранение не удалось. Проверьте соединение и убедитесь, что материал не изменён другим сотрудником.",
      );
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={modal}
      className={styles.dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label="Редактор материала"
    >
      <header className={styles.head}>
        <div>
          <small>БАЗА ЗНАНИЙ</small>
          <h2>{existing ? "Редактирование материала" : "Новый материал"}</h2>
        </div>
        <Button size="sm" onClick={() => setPreview(!preview)}>
          {preview ? <PenLine size={15} /> : <BookOpen size={15} />}
          {preview ? "К правкам" : "Предпросмотр"}
        </Button>
      </header>
      <fieldset disabled={saving} className={styles.main}>
        <div className={styles.meta}>
          <label>
            Название материала
            <input
              placeholder="Введите название"
              value={draft.title}
              onChange={(e) => change({ title: e.target.value })}
            />
          </label>
          <label>
            Категория
            <select
              value={draft.category}
              onChange={(e) => change({ category: e.target.value })}
            >
              {CATEGORIES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Проект
            {draft.category === "scripts" ? (
              <select
                value={draft.project_option_id ?? ""}
                onChange={(e) => {
                  const id = e.target.value;
                  change({
                    project_option_id: id || null,
                    project: projects.find((p) => p.id === id)?.value ?? "",
                  });
                }}
              >
                <option value="">Общий скрипт</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.value}
                    {p.is_active ? "" : " (архив)"}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={draft.project}
                placeholder="Все проекты"
                onChange={(e) => change({ project: e.target.value })}
              />
            )}
          </label>
        </div>
        <div className={styles.layout} hidden={preview}>
          <aside>
            <div className={styles.row}>
              <strong>Разделы · {parts.length}</strong>
              <Button
                size="sm"
                variant="ghost"
                aria-label="Добавить раздел"
                onClick={() => insert(false)}
              >
                <Plus size={16} />
                Добавить
              </Button>
            </div>
            <nav ref={nav} aria-label="Разделы материала">
              {parts.map((p, i) => (
                <button
                  key={p.key}
                  aria-pressed={i === active}
                  onClick={() => setActive(i)}
                >
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  {p.title || "Без названия"}
                </button>
              ))}
            </nav>
          </aside>
          <section className={styles.paper}>
            <div className={styles.row}>
              <input
                aria-label="Название раздела"
                placeholder="Название раздела"
                value={current.title}
                onChange={(e) => update({ title: e.target.value })}
              />
              <div className={styles.controls}>
                <Button
                  icon
                  size="sm"
                  title="Переместить вверх"
                  aria-label="Переместить вверх"
                  disabled={active === 0}
                  onClick={() => move(-1)}
                >
                  <ArrowUp size={16} />
                </Button>
                <Button
                  icon
                  size="sm"
                  title="Переместить вниз"
                  aria-label="Переместить вниз"
                  disabled={active === parts.length - 1}
                  onClick={() => move(1)}
                >
                  <ArrowDown size={16} />
                </Button>
                <Button
                  size="sm"
                  title="Дублировать раздел"
                  aria-label="Дублировать раздел"
                  onClick={() => insert(true)}
                >
                  <Copy size={15} />
                  Копия
                </Button>
                <Button
                  icon
                  size="sm"
                  variant="danger"
                  title="Удалить раздел"
                  aria-label="Удалить раздел"
                  onClick={remove}
                >
                  <Trash2 size={16} />
                </Button>
              </div>
            </div>
            <RichField
              key={current.key}
              doc={current.doc}
              onChange={(doc) => update({ doc })}
            />
          </section>
        </div>
        {preview && (
          <div className={styles.preview}>
            <h2>{draft.title}</h2>
            {parts.map((p, i) => (
              <section key={p.key}>
                <h3>
                  {i + 1}. {p.title}
                </h3>
                <RichContent doc={p.doc} />
              </section>
            ))}
          </div>
        )}
        <details>
          <summary>Примечание и источник</summary>
          <div className={styles.meta}>
            <label>
              Примечание
              <textarea
                value={draft.source_note}
                onChange={(e) => change({ source_note: e.target.value })}
              />
            </label>
            <label>
              Источник
              <input
                type="url"
                placeholder="https://"
                value={draft.source_url}
                onChange={(e) => change({ source_url: e.target.value })}
              />
            </label>
          </div>
        </details>
      </fieldset>
      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
      <footer className={styles.head}>
        <label>
          <input
            type="checkbox"
            checked={draft.archived}
            onChange={(e) => change({ archived: e.target.checked })}
          />{" "}
          В архиве
        </label>
        <Button disabled={saving} onClick={close}>
          Отмена
        </Button>
        <Button disabled={saving} variant="primary" onClick={save}>
          {saving ? "Сохранение…" : "Сохранить"}
        </Button>
      </footer>
    </dialog>
  );
}
