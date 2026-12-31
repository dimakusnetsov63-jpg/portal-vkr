"use client";
import { useEffect, useMemo, useState } from "react";
import { usePortal } from "@/components/portal/context/PortalContext";
import { PageHead } from "@/components/portal/ui/PageHead";
import { Icon } from "@/components/portal/ui/Icon";
import { Button } from "@/components/portal/ui/Button";
import { createClient } from "@/lib/supabase/client";
import { CATEGORIES, type Material } from "./knowledgeModel";
import styles from "./KnowledgeSection.module.css";
import {
  catalogEntry,
  filterCatalog,
  listKnowledgeCatalog,
  normalizedQuery,
  type CatalogMaterial,
} from "./knowledgeCatalog";
import { ScriptWorkspace } from "./ScriptWorkspace";
import { MaterialReader } from "./MaterialReader";
import { SamokatCalculator } from "./SamokatCalculator";
import { isSamokatCalculator } from "./samokatCalculatorModel";
import { CATEGORY_DETAILS, materialCount } from "./structuredMaterial";

import dynamic from "next/dynamic";
import { inTrash, trashChange, plainBody, type Draft } from "./richMaterial";
const MaterialEditor = dynamic(() => import("./MaterialEditor"), {
  ssr: false,
  loading: () => <p role="status">Загрузка редактора…</p>,
});
const blank: Draft = {
  title: "",
  category: "scripts",
  project: "",
  project_option_id: null,
  body: "",
  source_url: "",
  source_note: "",
  archived: false,
};
export function KnowledgeSection() {
  const {
    canEdit,
    pushToast,
    listOptions,
    currentUser,
    can,
    goto,
    vacancyProjects,
    openVacancyProjectDrawer,
  } = usePortal();
  const editAllowed = canEdit("knowledge");
  const [rows, setRows] = useState<CatalogMaterial[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [project, setProject] = useState("");
  const [tab, setTab] = useState<"main" | "archive" | "trash">("main");
  const archive = tab !== "main";
  const trash = tab === "trash" && editAllowed;
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [partIndex, setPartIndex] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [searchResult, setSearchResult] = useState<{
    query: string;
    ids: Set<string>;
    error: string;
  } | null>(null);
  const [bodyState, setBodyState] = useState<{
    key: string;
    body: string;
    error: string;
  } | null>(null);
  const [bodyRetry, setBodyRetry] = useState(0);
  const [editingVersion, setEditingVersion] = useState<string | null>(null);
  const normalized = normalizedQuery(q);
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const result = await listKnowledgeCatalog();
        if (!cancelled) setRows(result);
      } catch (e) {
        if (!cancelled)
          setError(
            e instanceof Error ? e.message : "Не удалось загрузить материалы",
          );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [reload]);
  useEffect(() => {
    if (!normalized) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const found = await listKnowledgeCatalog(normalized);
        if (!cancelled)
          setSearchResult({
            query: normalized,
            ids: new Set(found.map((r) => r.id)),
            error: "",
          });
      } catch {
        if (!cancelled)
          setSearchResult({
            query: normalized,
            ids: new Set(),
            error: "Не удалось выполнить поиск по текстам.",
          });
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [normalized, reload]);
  const projectOptions = useMemo(
    () =>
      listOptions
        .filter((o) => o.list_type === "project")
        .sort((a, b) => a.value.localeCompare(b.value, "ru")),
    [listOptions],
  );
  const resolvedRows = useMemo(
    () =>
      rows
        .filter((r) => inTrash(r) === trash)
        .map((r) => ({
          ...r,
          project:
            projectOptions.find((o) => o.id === r.project_option_id)?.value ??
            r.project,
        })),
    [rows, projectOptions, trash],
  );
  const projects = useMemo(
    () =>
      [
        ...new Set(
          resolvedRows
            .filter(
              (r) =>
                r.archived === archive &&
                (!category || r.category === category),
            )
            .map((r) => r.project)
            .filter(Boolean),
        ),
      ].sort((a, b) => a.localeCompare(b, "ru")),
    [resolvedRows, archive, category],
  );
  const searching = !!normalized && searchResult?.query !== normalized;
  const searchError =
    normalized && searchResult?.query === normalized ? searchResult.error : "";
  const matchedIds = normalized
    ? searchResult?.query === normalized
      ? searchResult.ids
      : new Set<string>()
    : null;
  const filtered = filterCatalog(
    resolvedRows,
    matchedIds,
    category,
    project,
    archive,
  ).sort((a, b) =>
    category === "scripts"
      ? a.project.localeCompare(b.project, "ru") ||
        a.title.localeCompare(b.title, "ru")
      : a.title.localeCompare(b.title, "ru"),
  );
  const selected = filtered.find((r) => r.id === selectedId) ?? filtered[0];
  const materialId = selected?.id,
    materialVersion = selected?.updated_at,
    hasBody = selected?.has_body;
  const bodyKey = materialId + ":" + materialVersion;
  useEffect(() => {
    if (!materialId || !materialVersion || !hasBody) return;
    let cancelled = false;
    async function loadBody() {
      try {
        const db = createClient();
        const { data, error } = await db
          .from("knowledge_materials")
          .select("body")
          .eq("id", materialId!)
          .eq("updated_at", materialVersion!)
          .single();
        if (error) throw error;
        if (!cancelled)
          setBodyState({ key: bodyKey, body: data.body, error: "" });
      } catch {
        if (!cancelled)
          setBodyState({
            key: bodyKey,
            body: "",
            error:
              "Не удалось загрузить текст. Если материал изменился, обновите каталог.",
          });
      }
    }
    void loadBody();
    return () => {
      cancelled = true;
    };
  }, [materialId, materialVersion, hasBody, bodyKey, bodyRetry]);
  const material: Material | null =
    selected && (!hasBody || (bodyState?.key === bodyKey && !bodyState.error))
      ? { ...selected, body: hasBody ? bodyState!.body : "" }
      : null;
  const bodyError = bodyState?.key === bodyKey ? bodyState.error : "";
  const reset = () => {
    setQ("");
    setCategory("");
    setProject("");
  };
  function startEdit(row?: Material, duplicate = false, index = 0) {
    if (!editAllowed) return;
    setPartIndex(index);
    setEditingId(duplicate ? null : (row?.id ?? null));
    setEditingVersion(row?.updated_at ?? null);
    setDraft(
      row
        ? {
            title: row.title + (duplicate ? " — копия" : ""),
            category: row.category,
            project: row.project,
            project_option_id: row.project_option_id,
            body: row.body,
            source_url: duplicate ? "" : row.source_url,
            source_note: row.source_note,
            archived: !duplicate && row.archived,
          }
        : {
            ...blank,
            category: category || blank.category,
            project,
            project_option_id:
              projectOptions.find((o) => o.value === project)?.id ?? null,
          },
    );
  }
  function accept(row: Material) {
    setRows((old) => [
      ...old.filter((r) => r.id !== row.id),
      catalogEntry(row),
    ]);
    setBodyState({
      key: row.id + ":" + row.updated_at,
      body: row.body,
      error: "",
    });
    setSearchResult(null);
  }
  async function save(draft: Draft) {
    if (!editAllowed || saving) throw Error();
    setSaving(true);
    try {
      const db = createClient();
      const linked = projectOptions.find(
        (o) => o.id === draft.project_option_id,
      );
      const payload = {
        ...draft,
        title: draft.title.trim(),
        project:
          draft.category === "scripts"
            ? (linked?.value ?? "")
            : draft.project.trim(),
        project_option_id:
          draft.category === "scripts" ? (linked?.id ?? null) : null,
      };
      const result = editingId
        ? await db
            .from("knowledge_materials")
            .update(payload)
            .eq("id", editingId)
            .eq("updated_at", editingVersion!)
            .select()
            .single()
        : await db
            .from("knowledge_materials")
            .insert(payload)
            .select()
            .single();
      if (result.error) throw result.error;
      accept(result.data);
      setTab(result.data.archived ? "archive" : "main");
      setSelectedId(result.data.id);
      reset();
      setDraft(null);
      pushToast("Материал сохранён");
    } finally {
      setSaving(false);
    }
  }
  async function toggleTrash(row: Material) {
    if (!editAllowed || saving) return;
    if (
      !trash &&
      !window.confirm(
        "Переместить «" +
          row.title +
          "» в корзину? Материал можно будет восстановить.",
      )
    )
      return;
    setSaving(true);
    try {
      const { data, error } = await createClient()
        .from("knowledge_materials")
        .update(trashChange(row))
        .eq("id", row.id)
        .eq("updated_at", row.updated_at)
        .select()
        .single();
      if (error) throw error;
      accept(data);
      if (trash) {
        setTab(data.archived ? "archive" : "main");
        reset();
        setSelectedId(row.id);
      } else {
        setSelectedId("");
        reset();
      }
      pushToast(trash ? "Материал восстановлен" : "Материал в корзине");
    } catch {
      pushToast(
        "Не удалось изменить материал. Обновите каталог и повторите попытку.",
        "error",
      );
    } finally {
      setSaving(false);
    }
  }
  async function copy(body: string) {
    try {
      await navigator.clipboard.writeText(body);
      pushToast("Текст скопирован");
    } catch {
      pushToast("Не удалось скопировать текст", "error");
    }
  }
  const calculator = selected ? isSamokatCalculator(selected) : false;
  const vacancyTitle =
    selected?.project === "Бургер кинг Россия"
      ? "Бургер Кинг"
      : selected?.project;
  const vacancy = can("vacancies")
    ? vacancyProjects.find(
        (v) =>
          !v.archived_at &&
          v.title.trim().toLowerCase() === vacancyTitle?.trim().toLowerCase(),
      )
    : undefined;
  return (
    <>
      <PageHead eyebrow="База знаний">
        Скрипты, ответы на возражения, документы и рабочие регламенты
        контакт-центра.
      </PageHead>
      <div className={styles.workspace}>
        <div className={styles.hero}>
          <div>
            <span className={styles.eyebrow}>РАБОЧАЯ БИБЛИОТЕКА</span>
            <h2>Вся информация для рекрутера</h2>
            <p>
              Поиск по текстам, проектам и категориям. Архивные версии отделены
              от основного списка.
            </p>
          </div>
          {editAllowed && (
            <Button data-guide="knowledge-new" onClick={() => startEdit()} variant="primary">
              <Icon name="plus" size={16} />
              Добавить материал
            </Button>
          )}
          <label className={styles.search}>
            <Icon name="search" />
            <input
              aria-label="Поиск в базе знаний"
              data-guide="knowledge-search" placeholder="Найти скрипт, правило, вопрос…"
              value={q}
              maxLength={500}
              onChange={(e) => {
                setQ(e.target.value);
              }}
            />
          </label>
        </div>
        <div className={styles.categories}>
          {CATEGORIES.map(([id, label]) => (
            <button
              type="button"
              key={id}
              aria-pressed={category === id}
              className={category === id ? styles.active : ""}
              onClick={() => {
                setCategory(category === id ? "" : id);
                setProject("");
              }}
            >
              <Icon
                name={
                  id === "scripts" || id === "objections" || id === "messages"
                    ? "message"
                    : id === "training"
                      ? "graduation"
                      : id === "rules"
                        ? "shield"
                        : "file"
                }
                size={19}
              />
              <strong>{label}</strong>
              <small>{CATEGORY_DETAILS[id].intro}</small>
              <span className={styles.count}>
                {materialCount(
                  resolvedRows.filter(
                    (r) => r.archived === archive && r.category === id,
                  ).length,
                )}
              </span>
            </button>
          ))}
        </div>
        <div className={styles.filters}>
          <div className={styles.toggle}>
            {(["main", "archive", "trash"] as const).map((t) =>
              t !== "trash" || editAllowed ? (
                <button
                  type="button"
                  key={t}
                  aria-pressed={tab === t}
                  className={tab === t ? styles.active : ""}
                  onClick={() => {
                    setTab(t);
                    setProject("");
                  }}
                >
                  {{ main: "Основные", archive: "Архив", trash: "Корзина" }[t]}
                </button>
              ) : null,
            )}
          </div>
          <select
            aria-label="Фильтр по проекту"
            value={project}
            onChange={(e) => {
              setProject(e.target.value);
            }}
          >
            <option value="">Все проекты</option>
            {projects.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <span>{searching ? "Поиск…" : materialCount(filtered.length)}</span>
          <Button variant="ghost" size="sm" onClick={reset}>
            Сбросить
          </Button>
        </div>
        {loading ? (
          <p>Загрузка базы знаний…</p>
        ) : error ? (
          <div className={styles.notice}>
            {error}{" "}
            <Button onClick={() => setReload((n) => n + 1)}>Повторить</Button>
          </div>
        ) : (
          <div className={styles.layout}>
            <aside className={styles.list} aria-label="Материалы">
              {searching ? (
                <p className={styles.empty}>Поиск по текстам…</p>
              ) : searchError ? (
                <div className={styles.notice}>
                  {searchError}{" "}
                  <Button
                    size="sm"
                    onClick={() => {
                      setSearchResult(null);
                      setReload((n) => n + 1);
                    }}
                  >
                    Повторить
                  </Button>
                </div>
              ) : filtered.length === 0 ? (
                <p className={styles.empty}>Ничего не найдено.</p>
              ) : (
                filtered.map((r, i) => (
                  <div className={styles.listGroup} key={r.id}>
                    {category === "scripts" &&
                      (i === 0 || filtered[i - 1].project !== r.project) && (
                        <div className={styles.groupTitle}>
                          {r.project || "Общие скрипты"}
                        </div>
                      )}
                    <button
                      type="button"
                      className={selected?.id === r.id ? styles.selected : ""}
                      aria-pressed={selected?.id === r.id}
                      onClick={() => {
                        setSelectedId(r.id);
                      }}
                    >
                      <span>
                        {CATEGORIES.find(([id]) => id === r.category)?.[1]}
                        {r.project ? " · " + r.project : ""}
                      </span>
                      <strong>{r.title}</strong>
                      <small>
                        {isSamokatCalculator(r)
                          ? "Интерактивный калькулятор"
                          : r.has_body
                            ? "Текст доступен"
                            : "Ссылка на источник"}
                      </small>
                    </button>
                  </div>
                ))
              )}
            </aside>
            <article className={styles.reader}>
              {selected ? (
                <>
                  <div className={styles.readerHead}>
                    <div>
                      <span className={styles.eyebrow}>
                        {
                          CATEGORIES.find(
                            ([id]) => id === selected.category,
                          )?.[1]
                        }
                        {selected.project ? " · " + selected.project : ""}
                      </span>
                      <h2>{selected.title}</h2>
                    </div>
                    <div className={styles.actions}>
                      {material?.body && selected.category !== "scripts" && (
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => copy(plainBody(material.body))}
                        >
                          Копировать текст
                        </Button>
                      )}
                      {vacancy && selected.category === "scripts" && (
                        <Button
                          size="sm"
                          onClick={() => {
                            openVacancyProjectDrawer(vacancy.id);
                            goto("vacancies");
                          }}
                        >
                          Условия вакансии
                        </Button>
                      )}
                      {editAllowed && material && (
                        <>
                          {!trash && (
                            <>
                              <Button
                                size="sm"
                                onClick={() => startEdit(material)}
                                disabled={saving}
                              >
                                Редактировать
                              </Button>
                              <Button
                                size="sm"
                                onClick={() => startEdit(material, true)}
                                disabled={saving}
                              >
                                Создать копию
                              </Button>
                            </>
                          )}
                          <Button
                            size="sm"
                            variant={trash ? "primary" : "danger"}
                            disabled={saving}
                            onClick={() => void toggleTrash(material)}
                          >
                            {trash ? "Восстановить" : "Удалить"}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  {trash ? (
                    <p className={styles.notice}>
                      Материал в корзине. Восстановите его для редактирования.
                    </p>
                  ) : (
                    selected.archived && (
                      <p className={styles.notice}>
                        Архивный материал. Не использовать как действующую
                        инструкцию без проверки.
                      </p>
                    )
                  )}
                  {!trash && selected.source_note && (
                    <p className={styles.meta}>{selected.source_note}</p>
                  )}
                  <p className={styles.meta}>
                    Информация из внутреннего источника. Проверяйте актуальность
                    условий и нормативов.
                  </p>
                  {!calculator &&
                    selected.source_url.startsWith("https://") && (
                      <a
                        className={styles.link}
                        href={selected.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Открыть оригинал ↗
                      </a>
                    )}
                  {calculator && (
                    <SamokatCalculator key={selected.id} onCopy={copy} />
                  )}
                  {bodyError ? (
                    <div className={styles.notice}>
                      {bodyError}{" "}
                      <Button
                        size="sm"
                        onClick={() => {
                          setBodyState(null);
                          setBodyRetry((n) => n + 1);
                          setReload((n) => n + 1);
                        }}
                      >
                        Повторить
                      </Button>
                    </div>
                  ) : !material ? (
                    <p>Загрузка текста материала…</p>
                  ) : material.body && selected.category === "scripts" ? (
                    <ScriptWorkspace
                      key={selected.id + ":" + selected.updated_at}
                      material={material}
                      recruiterName={currentUser.full_name}
                      onCopy={copy}
                    />
                  ) : material.body ? (
                    <MaterialReader
                      onEdit={
                        editAllowed && !trash
                          ? (index) => startEdit(material, false, index)
                          : undefined
                      }
                      key={selected.id + ":" + selected.updated_at}
                      material={material}
                      onCopy={copy}
                    />
                  ) : (
                    !calculator && (
                      <p className={styles.empty}>Текст пока не добавлен.</p>
                    )
                  )}
                </>
              ) : (
                <p className={styles.empty}>Выберите материал слева.</p>
              )}
            </article>
          </div>
        )}
      </div>
      {draft && editAllowed && (
        <MaterialEditor
          initial={draft}
          existing={!!editingId}
          index={partIndex}
          projects={projectOptions}
          onSave={save}
          onClose={() => setDraft(null)}
        />
      )}
    </>
  );
}
