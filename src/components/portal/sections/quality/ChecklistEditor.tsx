"use client";

import { useEffect, useMemo, useState } from "react";
import { usePortal } from "@/components/portal/context/PortalContext";
import { Accordion, AccordionItem } from "@/components/portal/ui/Accordion";
import { Badge } from "@/components/portal/ui/Badge";
import { Button } from "@/components/portal/ui/Button";
import { Icon } from "@/components/portal/ui/Icon";
import { ErrorState, SkeletonLines } from "@/components/portal/ui/StateViews";
import { activeListOptions } from "@/lib/portal/candidateOptions";
import {
  getChecklistTree,
  QualityChecklistConflictError,
  saveChecklistTree,
} from "@/lib/supabase/qualityRepo";
import type { QualityItemScale, QualityDepartment } from "@/lib/supabase/quality.types";
import primitives from "@/components/portal/ui/primitives.module.css";
import styles from "./QualitySection.module.css";
import {
  addGroup,
  addItem,
  copyDraft,
  draftFromTree,
  draftToPayload,
  emptyChecklist,
  emptySourceChecklist,
  editableSourceRule,
  moveGroup,
  moveItem,
  removeGroup,
  removeItem,
  updateGroup,
  updateItem,
  validateChecklistDraft,
  type ChecklistDraft,
} from "./checklistDraft";
import { kindLabels, QUALITY_KINDS, optionsWithCurrent, scaleValueLabel, scaleValues } from "./qualityOptions";

/**
 * Редактор шаблона: блоки и пункты.
 *
 * Устроен как черновик поверх загруженного дерева — правки копятся в
 * состоянии и уходят одним сохранением. Пошаговая запись «изменил пункт →
 * запрос» дала бы шаблон в промежуточном состоянии посреди работы, а по
 * нему в это время заполняют проверки.
 *
 * Вся логика над черновиком — в `checklistDraft.ts`, здесь только разметка
 * и вызовы. Перестановки и удаления во вложенном списке легко ломают
 * порядок или теряют `id` существующей строки, а потеря `id` не выглядит
 * ошибкой на экране: строка сохранится как новая, старая уйдёт в архив
 * вместе со ссылками из прошлых проверок.
 */

const SCALE_LABELS: Record<QualityItemScale, string> = {
  "0-1-2": "Да / Частично / Нет",
  "0-2": "Да / Нет",
  yes_no: "Переключатель блока",
};

const SCALES: QualityItemScale[] = ["0-1-2", "0-2", "yes_no"];

export function ChecklistEditor({
  department,
  checklistId,
  copyOf,
  onClose,
  onSaved,
}: {
  /** `null` — создание нового шаблона. */
  department: QualityDepartment;
  checklistId: string | null;
  /** Идентификатор шаблона-источника: дерево грузится из него, но сохранится как новое. */
  copyOf?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { listOptions, canEdit, pushToast } = usePortal();
  const editable = canEdit("quality");
  const source = department !== "recruiter";

  const projectOptions = useMemo(
    () => activeListOptions(listOptions, "project").map((option) => option.value),
    [listOptions],
  );

  const [draft, setDraft] = useState<ChecklistDraft>(() => source ? emptySourceChecklist() : emptyChecklist());
  const [version, setVersion] = useState<number | null>(null);
  // Проект, с которым шаблон был открыт. Нужен, чтобы отличить смену проекта
  // от простого редактирования: смена переносит шаблон, а не копирует его.
  const [savedProject, setSavedProject] = useState<string | null>(null);
  const [loading, setLoading] = useState(checklistId !== null || copyOf !== undefined);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const sourceId = checklistId ?? copyOf ?? null;

  useEffect(() => {
    if (!sourceId) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка дерева шаблона
    setLoading(true);
    setFailed(false);

    getChecklistTree(sourceId)
      .then((tree) => {
        if (cancelled) return;
        const loaded = draftFromTree(tree);
        if (source && (!loaded.sourceSpec || loaded.sourceSpec.historical)) { setFailed(true); return; }
        // Копия: то же дерево, но без идентификаторов — сохранится как новый
        // шаблон. Название подсказывает, что это копия, чтобы два одинаковых
        // «Прослушка КЦ» не оказались в списке рядом.
        // У копии проект очищается намеренно. Оставить проект источника
        // значило бы предложить сохранение, которое заведомо отвергнут:
        // действующий шаблон на пару «вид + проект» может быть только один.
        setDraft(copyOf ? { ...copyDraft(loaded, `${loaded.title} — копия`), project: "" } : loaded);
        setVersion(copyOf ? null : tree.checklist.version);
        setSavedProject(copyOf ? null : (tree.checklist.project ?? ""));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sourceId, copyOf, source]);

  const errors = useMemo(() => validateChecklistDraft(draft), [draft]);

  /** Правка существующего шаблона, у которой сменили проект: он переедет. */
  const movesTemplate = savedProject !== null && draft.project !== savedProject;

  /**
   * Сколько пунктов и сколько блоков идут в итог — то, что важно увидеть до
   * сохранения: блок вне итога виден в проверке, но на цифру не влияет, и
   * перепутать это дорого.
   */
  const stats = useMemo(() => {
    const items = draft.groups.reduce((sum, group) => sum + group.items.length, 0);
    const counted = draft.groups.filter((group) => group.countsInTotal).length;
    const maximum = draft.groups.reduce((sum, group) => sum + group.items.reduce((n, item) => n + item.weight, 0), 0);
    return { items, counted, groups: draft.groups.length, maximum };
  }, [draft]);

  async function save() {
    if (errors.length > 0) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    try {
      await saveChecklistTree(checklistId, {...draftToPayload(draft),department}, version);
      pushToast(checklistId ? "Шаблон сохранён" : "Шаблон создан");
      onSaved();
    } catch (error) {
      if (error instanceof QualityChecklistConflictError) {
        pushToast(error.message, "error");
      } else {
        pushToast(error instanceof Error ? error.message : "Не удалось сохранить шаблон", "error");
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <SkeletonLines lines={12} />;
  if (failed) return <ErrorState onRetry={onClose} />;

  return (
    <div className={styles.editor}>
      <div className={primitives.toolbar}>
        <Button size="sm" onClick={onClose}>
          <Icon name="chevron" size={14} />
          К списку шаблонов
        </Button>
        <div className={primitives.spacer} />
        <span className={primitives.muted}>
          {stats.groups} блоков · {stats.items} пунктов · {source ? `максимум ${stats.maximum} / 100 баллов` : `в итог идут ${stats.counted}`}
        </span>
        {editable && (
          <Button variant="primary" size="sm" disabled={saving} onClick={() => void save()}>
            {saving ? "Сохранение…" : "Сохранить"}
          </Button>
        )}
      </div>

      {showErrors && errors.length > 0 && (
        <div className={`${primitives.banner} ${primitives.bannerCritical}`}>
          <ul className={styles.errorList}>
            {errors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className={primitives.fieldRow}>
        <label className={primitives.field}>
          <span>Название шаблона</span>
          <input
            value={draft.title}
            maxLength={200}
            disabled={!editable}
            placeholder={kindLabels(department).call}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          />
        </label>
        <label className={primitives.field}>
          <span>Вид проверки</span>
          <select
            value={draft.kind}
            disabled={!editable || source}
            onChange={(event) => setDraft({ ...draft, kind: event.target.value as ChecklistDraft["kind"] })}
          >
            {QUALITY_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kindLabels(department)[kind]}
              </option>
            ))}
          </select>
        </label>
        <label className={primitives.field}>
          <span>Проект</span>
          <select
            value={draft.project}
            disabled={!editable}
            onChange={(event) => setDraft({ ...draft, project: event.target.value })}
          >
            <option value="">{source ? "Выберите проект" : "Все проекты (общий шаблон)"}</option>
            {optionsWithCurrent(projectOptions, draft.project).map((project) => (
              <option key={project} value={project}>
                {project}
              </option>
            ))}
          </select>
          {/*
            Смена проекта у сохранённого шаблона переносит его, а не копирует:
            строка одна, у неё просто меняется значение. Однажды так и вышло —
            единственный общий чек-лист звонка переназначили на один проект, и
            остальные двадцать молча остались без шаблона. Предупреждение
            появляется ровно в момент, когда это происходит, и называет
            действие, которое человек, скорее всего, имел в виду.
          */}
          {movesTemplate ? (
            <span className={`${styles.fieldNote} ${styles.fieldNoteWarning}`}>
              Шаблон <b>перейдёт</b> {draft.project ? `к проекту «${draft.project}»` : "ко всем проектам"} и
              перестанет применяться {savedProject ? `к «${savedProject}»` : "как общий"}. Копии не создастся.
              Нужен отдельный шаблон для другого проекта — вернитесь к списку и нажмите «Копировать».
            </span>
          ) : (
            <span className={styles.fieldNote}>
              {source ? "Отдельный шаблон конкретного проекта; название отличает направления." : "Проектный шаблон вытесняет общий для своего проекта. Общий остаётся для всех остальных."}
            </span>
          )}
        </label>
      </div>

      {source && draft.sourceSpec && <>
        <p className={styles.fieldNote}>Все блоки входят в итог, максимум — 100 баллов. «н/д» и автоматическое обнуление в этой методике не применяются.</p>
        <label className={primitives.field}>
          <span>Легенда и инструкция проверяющего</span>
          <textarea rows={5} value={draft.sourceSpec.legend.join("\n\n")} disabled={!editable}
            onChange={event => setDraft(old => old.sourceSpec ? { ...old, sourceSpec: { ...old.sourceSpec, legend: event.target.value.split("\n\n") } } : old)} />
        </label>
        {draft.sourceSpec.sourceUrl && <a href={draft.sourceSpec.sourceUrl} target="_blank" rel="noreferrer">Исходная таблица ↗</a>}
        {draft.sourceSpec.totalFormula && <details className={styles.managerCriteria}>
          <summary>Формулы и показатели оригинала (справочно)</summary>
          <p className={styles.managerText}>{draft.sourceSpec.totalFormula}</p>
          {draft.sourceSpec.headers.filter(Boolean).map((header, i) => <p key={i}>{header}</p>)}
          {draft.sourceSpec.metrics.map((metric, i) => <p className={styles.managerText} key={i}>{metric.label}{"\n"}{metric.formula}</p>)}
        </details>}
      </>}
      <Accordion>
        {draft.groups.map((group, groupIndex) => (
          <AccordionItem
            key={group.id ?? `new-${groupIndex}`}
            defaultOpen={draft.groups.length <= 3}
            title={
              <span className={styles.groupHeading}>
                {group.title.trim() || `Блок ${groupIndex + 1}`}
                <span className={primitives.muted}>· {group.items.length} п.</span>
                {!group.countsInTotal && <Badge color="gray">не в итог</Badge>}
              </span>
            }
            headerExtra={
              editable ? (
                <>
                  <button
                    type="button"
                    className={primitives.btnIcon}
                    aria-label="Поднять блок"
                    disabled={groupIndex === 0}
                    onClick={() => setDraft(moveGroup(draft, groupIndex, -1))}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className={primitives.btnIcon}
                    aria-label="Опустить блок"
                    disabled={groupIndex === draft.groups.length - 1}
                    onClick={() => setDraft(moveGroup(draft, groupIndex, 1))}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className={primitives.btnIcon}
                    aria-label="Убрать блок"
                    onClick={() => setDraft(removeGroup(draft, groupIndex))}
                  >
                    <Icon name="x" size={14} />
                  </button>
                </>
              ) : undefined
            }
          >
            <div className={primitives.fieldRow}>
              <label className={primitives.field}>
                <span>Название блока</span>
                <input
                  value={group.title}
                  maxLength={200}
                  disabled={!editable}
                  onChange={(event) => setDraft(updateGroup(draft, groupIndex, { title: event.target.value }))}
                />
              </label>
              <label className={primitives.checkLabel}>
                <input
                  type="checkbox"
                  checked={source || group.countsInTotal}
                  disabled={!editable || source}
                  onChange={(event) =>
                    setDraft(updateGroup(draft, groupIndex, { countsInTotal: event.target.checked }))
                  }
                />
                Входит в общий итог
              </label>
            </div>

            <div className={styles.itemRows}>
              {group.items.map((item, itemIndex) => (
                <div key={item.id ?? `new-${itemIndex}`} className={styles.itemRow}>
                  {source ? <textarea
                    className={styles.itemTitleInput}
                    value={item.title}
                    maxLength={12000}
                    rows={3}
                    disabled={!editable}
                    placeholder="Формулировка критерия"
                    onChange={event => setDraft(updateItem(draft, groupIndex, itemIndex, { title: event.target.value }))}
                  /> : <input
                    className={styles.itemTitleInput}
                    value={item.title}
                    maxLength={500}
                    disabled={!editable}
                    placeholder="Формулировка критерия"
                    onChange={(event) =>
                      setDraft(updateItem(draft, groupIndex, itemIndex, { title: event.target.value }))
                    }
                  />}

                  <select
                    className={primitives.select}
                    value={item.scale}
                    disabled={!editable}
                    onChange={(event) =>
                      setDraft(updateItem(draft, groupIndex, itemIndex, {
                        scale: event.target.value as QualityItemScale,
                        ...(source && item.scale !== "0-1-2" && event.target.value === "0-1-2"
                          ? { sourceRule: { ...editableSourceRule(item), partialPoints: item.weight / 2 } } : {}),
                      }))
                    }
                  >
                    {SCALES.filter(scale => !source || scale !== "yes_no").map((scale) => (
                      <option key={scale} value={scale}>
                        {SCALE_LABELS[scale]}
                      </option>
                    ))}
                  </select>

                  <label className={styles.weightField}>
                    <span>{source ? "баллы за «Да»" : "вес"}</span>
                    <input
                      type="number"
                      min={1}
                      max={source ? 100 : 10}
                      value={item.weight}
                      disabled={!editable || item.scale === "yes_no"}
                      onChange={(event) =>
                        setDraft(
                          updateItem(draft, groupIndex, itemIndex, { weight: Number(event.target.value) || 1,
                            ...(source ? { sourceRule: { ...editableSourceRule(item), partialPoints: Math.min(editableSourceRule(item).partialPoints, Number(event.target.value) || 1) } } : {}) }),
                        )
                      }
                    />
                  </label>

                  {/* Переключатель баллов не даёт вовсе, поэтому ни «н/д», ни
                      «критический» к нему неприменимы — он включает и
                      выключает свой блок. */}
                  {!source && <><label className={primitives.checkLabel}>
                    <input
                      type="checkbox"
                      checked={item.scale === "yes_no" ? false : item.allowNa}
                      disabled={!editable || item.scale === "yes_no"}
                      onChange={(event) =>
                        setDraft(updateItem(draft, groupIndex, itemIndex, { allowNa: event.target.checked }))
                      }
                    />
                    н/д
                  </label>

                  <label className={primitives.checkLabel} title="Ноль по этому пункту обнуляет итог всей проверки">
                    <input
                      type="checkbox"
                      checked={item.isCritical}
                      disabled={!editable || item.scale === "yes_no"}
                      onChange={(event) =>
                        setDraft(updateItem(draft, groupIndex, itemIndex, { isCritical: event.target.checked }))
                      }
                    />
                    критический
                  </label></>}
                  {source && item.scale === "0-1-2" && <label className={styles.weightField}>
                    <span>баллы за «Частично»</span>
                    <input type="number" min={0} max={item.weight} step="any" value={editableSourceRule(item).partialPoints}
                      disabled={!editable} onChange={event => setDraft(updateItem(draft, groupIndex, itemIndex,
                        { sourceRule: { ...editableSourceRule(item), partialPoints: Number(event.target.value) } }))} />
                  </label>}

                  {editable && (
                    <div className={styles.itemRowActions}>
                      <button
                        type="button"
                        className={primitives.btnIcon}
                        aria-label="Поднять пункт"
                        disabled={itemIndex === 0}
                        onClick={() => setDraft(moveItem(draft, groupIndex, itemIndex, -1))}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className={primitives.btnIcon}
                        aria-label="Опустить пункт"
                        disabled={itemIndex === group.items.length - 1}
                        onClick={() => setDraft(moveItem(draft, groupIndex, itemIndex, 1))}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className={primitives.btnIcon}
                        aria-label="Убрать пункт"
                        onClick={() => setDraft(removeItem(draft, groupIndex, itemIndex))}
                      >
                        <Icon name="x" size={14} />
                      </button>
                    </div>
                  )}

                  {/* Как пункт будет выглядеть в проверке. Шкала задаётся
                      словами «Да / Частично / Нет», но увидеть настоящие
                      кнопки полезнее любого описания. */}
                  <div className={styles.itemPreview}>
                    {scaleValues(item.scale).map((value) => (
                      <span key={value} className={styles.previewChip}>
                        {scaleValueLabel(item.scale, value)}{source ? ` · ${value === 2 ? item.weight : value === 1 ? editableSourceRule(item).partialPoints : 0}` : ""}
                      </span>
                    ))}
                  </div>
                  {source && <label className={`${primitives.field} ${styles.itemTitleInput}`}>
                    <span>Расшифровка критериев оценки</span>
                    <textarea rows={3} value={editableSourceRule(item).criteria} disabled={!editable}
                      onChange={event => setDraft(updateItem(draft, groupIndex, itemIndex,
                        { sourceRule: { ...editableSourceRule(item), criteria: event.target.value } }))} />
                  </label>}
                </div>
              ))}
            </div>

            {editable && (
              <Button size="sm" onClick={() => setDraft(addItem(draft, groupIndex))}>
                <Icon name="plus" size={14} />
                Добавить пункт
              </Button>
            )}
          </AccordionItem>
        ))}
      </Accordion>

      {editable && (
        <Button onClick={() => setDraft(addGroup(draft))}>
          <Icon name="plus" size={14} />
          Добавить блок
        </Button>
      )}

      {checklistId && (
        <p className={styles.fieldNote}>
          Пункты, по которым уже выставляли оценки, при удалении уходят в архив, а не пропадают: прошлые проверки
          показывают тот состав, каким их заполняли.
        </p>
      )}
    </div>
  );
}
