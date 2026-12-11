"use client";
import { useMemo, useState } from "react";
import { Button } from "@/components/portal/ui/Button";
import { Icon } from "@/components/portal/ui/Icon";
import { paragraphs, type Material } from "./knowledgeModel";
import {
  CATEGORY_DETAILS,
  lineKind,
  sectionMatches,
  structuredSections,
  type ReadingSection,
} from "./structuredMaterial";
import { readParts, nodeText, type Part, safeImage } from "./richMaterial";
import { RichContent } from "./RichContent";
import styles from "./StructuredMaterial.module.css";

function LinkedText({ text }: { text: string }) {
  const parts = text.split(/(https:\/\/[^\s<>"']+)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("https://") ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer">
            {p}
          </a>
        ) : (
          p
        ),
      )}
    </>
  );
}
function MaterialLine({ line }: { line: string }) {
  const image = line.match(/^!\[([^\]]*)\]\(((?:https?:\/\/|\/)[^)]+)\)$/u);
  if (image && safeImage(image[2]))
    return (
      <figure className={styles.materialImage}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={image[2]} alt={image[1] || "Изображение"} loading="lazy" referrerPolicy="no-referrer" />
      </figure>
    );
  return <LinkedText text={line} />;
}
function SectionCard({
  section,
  index,
  message,
  onCopy,
  part,
  onEdit,
}: {
  part?: Part;
  onEdit?: (index: number) => void;
  section: ReadingSection;
  index: number;
  message: boolean;
  onCopy: (text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = section.lines.join("\n");
  return (
    <section className={styles.section} aria-label={section.title}>
      <header className={styles.sectionHead}>
        <span className={styles.index}>
          {String(index + 1).padStart(2, "0")}
        </span>
        <div>
          <h3>{section.title}</h3>
          <span>{section.lines.length} фрагм.</span>
        </div>
      </header>
      {draft !== null ? (
        <div className={styles.edit}>
          <label>
            Рабочая копия сообщения
            <textarea
              rows={Math.min(14, Math.max(4, section.lines.length))}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <p>
            Проверьте имена, суммы, адреса и даты перед отправкой. Исходный
            материал не изменяется.
          </p>
        </div>
      ) : (
        <div className={styles.content}>
          {part ? (
            <RichContent doc={part.doc} />
          ) : (
            section.lines.map((line, i) => {
              const kind = lineKind(line);
              return kind === "link" ? (
                <a
                  key={i}
                  className={styles.fileLink}
                  href={line}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon name="file" size={16} /> Открыть файл / источник{" "}
                  <span>↗</span>
                </a>
              ) : (
                <div className={styles[kind]} key={i}>
                  <MaterialLine line={line} />
                </div>
              );
            })
          )}
          {!section.lines.length && (
            <p className={styles.muted}>Заголовок из исходного материала.</p>
          )}
        </div>
      )}
      <footer className={styles.footer}>
        {onEdit && (
          <Button size="sm" variant="ghost" onClick={() => onEdit(index)}>
            Редактировать раздел
          </Button>
        )}
        {message && section.lines.length > 0 && (
          <Button
            size="sm"
            onClick={() => setDraft((d) => (d === null ? text : null))}
          >
            {draft === null ? "Подготовить сообщение" : "Вернуть оригинал"}
          </Button>
        )}
        <Button
          size="sm"
          onClick={() =>
            void onCopy(
              draft ??
                (message
                  ? text
                  : [section.heading, ...section.lines]
                      .filter(Boolean)
                      .join("\n")),
            )
          }
        >
          {message ? "Копировать сообщение" : "Копировать раздел"}
        </Button>
      </footer>
    </section>
  );
}
export function MaterialReader({
  material,
  onCopy,
  onEdit,
}: {
  onEdit?: (index: number) => void;
  material: Material;
  onCopy: (text: string) => Promise<void>;
}) {
  const parts = useMemo(() => readParts(material.body), [material.body]);
  const sections = useMemo(
    () =>
      parts?.map((p) => ({
        title: p.title,
        heading: p.title,
        lines: nodeText(p.doc).split("\n"),
      })) ?? structuredSections(material),
    [parts, material],
  );
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [mode, setMode] = useState<"structured" | "original">("structured");
  const details = CATEGORY_DETAILS[material.category];
  const visible = sections
    .map((s, i) => ({ s, i }))
    .filter(
      ({ s, i }) =>
        sectionMatches(s, query) && (selected === null || i === selected),
    );
  return (
    <div className={styles.reader}>
      <div className={styles.overview}>
        <div>
          <span className={styles.kicker}>{details?.part ?? "Содержание"}</span>
          <h3>{sections.length} разделов</h3>
          <p>{details?.intro ?? "Материал"} · поиск и копирование</p>
        </div>
        <div className={styles.tabs}>
          <button
            type="button"
            aria-pressed={mode === "structured"}
            className={mode === "structured" ? styles.active : ""}
            onClick={() => setMode("structured")}
          >
            По разделам
          </button>
          <button
            type="button"
            aria-pressed={mode === "original"}
            className={mode === "original" ? styles.active : ""}
            onClick={() => setMode("original")}
          >
            Оригинал
          </button>
        </div>
      </div>
      {mode === "original" ? (
        <div className={styles.original}>
          {parts
            ? parts.map((p, i) => (
                <section key={i}>
                  <h3>{p.title}</h3>
                  <RichContent doc={p.doc} />
                </section>
              ))
            : paragraphs(material.body).map((line, i) => (
                <MaterialLine key={i} line={line} />
              ))}
        </div>
      ) : (
        <>
          <label className={styles.search}>
            <Icon name="search" size={18} />
            <input
              aria-label="Поиск по содержанию"
              placeholder="Найти тему, условие или фразу…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelected(null);
              }}
            />
          </label>
          {sections.length > 1 && (
            <div className={styles.navigation}>
              <div className={styles.navHead}>
                <strong>Быстрый переход</strong>
                <span>
                  {visible.length} / {sections.length}
                </span>
              </div>
              <div className={styles.navItems}>
                <button
                  type="button"
                  aria-pressed={selected === null}
                  className={selected === null ? styles.active : ""}
                  onClick={() => {
                    setSelected(null);
                    setQuery("");
                  }}
                >
                  Все разделы
                </button>
                {sections.map(
                  (s, i) =>
                    sectionMatches(s, query) && (
                      <button
                        type="button"
                        key={i}
                        aria-pressed={selected === i}
                        className={selected === i ? styles.active : ""}
                        onClick={() => setSelected(selected === i ? null : i)}
                      >
                        {i + 1}. {s.title}
                      </button>
                    ),
                )}
              </div>
            </div>
          )}
          {material.category === "messages" && (
            <p className={styles.notice}>
              Это исходные шаблоны, а не проверенные текущие предложения. Перед
              копированием откройте рабочую копию и уточните данные и условия.
            </p>
          )}
          {material.category === "documents" && (
            <p className={styles.notice}>
              Внутренний справочный материал. Условия оформления и ограничения
              необходимо проверять у ответственного специалиста. Не используйте
              список как автоматический критерий отказа.
            </p>
          )}
          {material.category === "objections" && (
            <p className={styles.notice}>
              Выберите тему или найдите слова кандидата. Сохраняйте
              добровольность решения; сверяйте условия с актуальной вакансией.
            </p>
          )}
          {visible.length ? (
            visible.map(({ s, i }) => (
              <SectionCard
                key={i}
                section={s}
                part={parts?.[i]}
                onEdit={onEdit}
                index={i}
                message={material.category === "messages"}
                onCopy={onCopy}
              />
            ))
          ) : (
            <p className={styles.muted}>По запросу ничего не найдено.</p>
          )}
        </>
      )}
    </div>
  );
}
