import type { QualityChecklistTree, QualityItemScale, QualityKind } from "@/lib/supabase/quality.types";
import { sourceRule, sourceSpec, type SourceRule, type SourceSpec } from "./managerSourceModel";

/**
 * Черновик редактора шаблона: блоки и пункты в том виде, в каком их правят,
 * плюс операции над ним.
 *
 * Всё здесь чистое и без React. Причина не в опрятности: правка шаблона —
 * это перестановки, добавления и удаления во вложенном списке, где легко
 * незаметно порвать порядок или потерять `id` существующей строки. Потеря
 * `id` не выглядит ошибкой на экране: строка просто сохранится как новая, а
 * старая уйдёт в архив вместе со ссылками на неё из прошлых проверок.
 * Поэтому операции проверяются тестами, а не глазами.
 *
 * `id: null` означает «новая строка» — база вставит её и вернёт настоящий
 * идентификатор. Копия шаблона делается обнулением всех `id`.
 */

export interface ItemDraft {
  id: string | null;
  title: string;
  scale: QualityItemScale;
  weight: number;
  allowNa: boolean;
  isCritical: boolean;
  sourceRule?: SourceRule;
}

export interface GroupDraft {
  id: string | null;
  title: string;
  countsInTotal: boolean;
  sourceBlock?: number;
  items: ItemDraft[];
}

export interface ChecklistDraft {
  title: string;
  kind: QualityKind;
  /** Пустая строка — общий шаблон, он же `project is null` в базе. */
  project: string;
  groups: GroupDraft[];
  sourceSpec?: SourceSpec;
}

export function emptyItem(): ItemDraft {
  return { id: null, title: "", scale: "0-1-2", weight: 1, allowNa: true, isCritical: false };
}

export function emptyGroup(): GroupDraft {
  return { id: null, title: "", countsInTotal: true, items: [emptyItem()] };
}

export function emptyChecklist(kind: QualityKind = "call"): ChecklistDraft {
  return { title: "", kind, project: "", groups: [emptyGroup()] };
}

export function emptySourceChecklist(): ChecklistDraft {
  return {
    ...emptyChecklist(),
    sourceSpec: { sourceUrl: "", sheet: "", sourceProject: "", hiddenTest: false,
      totalFormula: "", headers: [], metrics: [], legend: [], blockMax: [] },
    groups: [{ ...emptyGroup(), items: [{ ...emptyItem(), weight: 100, allowNa: false }] }],
  };
}

export function editableSourceRule(item: ItemDraft): SourceRule {
  return item.sourceRule ?? { row: 0, number: "", criteria: "", pointsLabel: "",
    yesPoints: item.weight, partialPoints: item.weight / 2, allowed: ["Да", "Нет", "Частично"] };
}

/**
 * Черновик из загруженного дерева. Архивные блоки и пункты в дерево не
 * приходят вовсе (`getChecklistTree` их не отдаёт), поэтому редактор их не
 * видит и не трогает: сохранение оставит их архивными, как есть.
 */
export function draftFromTree(tree: QualityChecklistTree): ChecklistDraft {
  return {
    title: tree.checklist.title,
    kind: tree.checklist.kind as QualityKind,
    project: tree.checklist.project ?? "",
    sourceSpec: sourceSpec(tree.checklist.source_spec) ?? undefined,
    groups: tree.groups.map(({ group, items }) => ({
      id: group.id,
      title: group.title,
      countsInTotal: group.counts_in_total,
      sourceBlock: group.sort_order,
      items: items.map((item) => ({
        id: item.id,
        title: item.title,
        scale: item.scale as QualityItemScale,
        weight: item.weight,
        allowNa: item.allow_na,
        isCritical: item.is_critical,
        sourceRule: sourceRule(item.source_rule) ?? undefined,
      })),
    })),
  };
}

/**
 * Копия шаблона: то же дерево, но все `id` обнулены — при сохранении
 * получится новый шаблон со своими строками.
 *
 * Ради этого редактор и стоит заводить: в чек-листе «Прослушки КЦ» тридцать
 * пять пунктов, и завести проектный вариант перепечатыванием никто не
 * станет.
 */
export function copyDraft(draft: ChecklistDraft, title: string): ChecklistDraft {
  return {
    ...draft,
    title,
    groups: draft.groups.map((group) => ({
      ...group,
      id: null,
      items: group.items.map((item) => ({ ...item, id: null })),
    })),
  };
}

function move<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function moveGroup(draft: ChecklistDraft, index: number, direction: -1 | 1): ChecklistDraft {
  return { ...draft, groups: move(draft.groups, index, direction) };
}

export function moveItem(
  draft: ChecklistDraft,
  groupIndex: number,
  itemIndex: number,
  direction: -1 | 1,
): ChecklistDraft {
  const group = draft.groups[groupIndex];
  if (!group) return draft;
  const groups = [...draft.groups];
  groups[groupIndex] = { ...group, items: move(group.items, itemIndex, direction) };
  return { ...draft, groups };
}

export function updateGroup(draft: ChecklistDraft, index: number, patch: Partial<GroupDraft>): ChecklistDraft {
  const group = draft.groups[index];
  if (!group) return draft;
  const groups = [...draft.groups];
  groups[index] = { ...group, ...patch };
  return { ...draft, groups };
}

export function updateItem(
  draft: ChecklistDraft,
  groupIndex: number,
  itemIndex: number,
  patch: Partial<ItemDraft>,
): ChecklistDraft {
  const group = draft.groups[groupIndex];
  if (!group?.items[itemIndex]) return draft;
  const items = [...group.items];
  items[itemIndex] = { ...items[itemIndex], ...patch };
  const groups = [...draft.groups];
  groups[groupIndex] = { ...group, items };
  return { ...draft, groups };
}

export function addGroup(draft: ChecklistDraft): ChecklistDraft {
  return { ...draft, groups: [...draft.groups, emptyGroup()] };
}

export function removeGroup(draft: ChecklistDraft, index: number): ChecklistDraft {
  return { ...draft, groups: draft.groups.filter((_, i) => i !== index) };
}

export function addItem(draft: ChecklistDraft, groupIndex: number): ChecklistDraft {
  const group = draft.groups[groupIndex];
  if (!group) return draft;
  const groups = [...draft.groups];
  groups[groupIndex] = { ...group, items: [...group.items, emptyItem()] };
  return { ...draft, groups };
}

export function removeItem(draft: ChecklistDraft, groupIndex: number, itemIndex: number): ChecklistDraft {
  const group = draft.groups[groupIndex];
  if (!group) return draft;
  const groups = [...draft.groups];
  groups[groupIndex] = { ...group, items: group.items.filter((_, i) => i !== itemIndex) };
  return { ...draft, groups };
}

/**
 * Что не так с шаблоном. Пустой список — можно сохранять.
 *
 * Те же правила стоят в базе: она — место, где они действительно
 * соблюдаются, а здесь человек видит их до нажатия, а не в виде ошибки
 * после. Расхождение допустимо в одну сторону: интерфейс может запрещать
 * больше, но не меньше.
 */
export function validateChecklistDraft(draft: ChecklistDraft): string[] {
  const errors: string[] = [];

  if (draft.title.trim() === "") errors.push("Название шаблона обязательно.");
  if (draft.groups.length === 0) errors.push("В шаблоне должен быть хотя бы один блок.");
  if (draft.sourceSpec) {
    if (!draft.project.trim()) errors.push("Укажите конкретный проект.");
    if (draft.kind !== "call") errors.push("Для тайной проверки используется основной вид проверки.");
    if (draft.groups.reduce((sum, group) => sum + group.items.reduce((n, item) => n + item.weight, 0), 0) !== 100) {
      errors.push("Максимум баллов всех критериев должен быть ровно 100.");
    }
  }

  draft.groups.forEach((group, groupIndex) => {
    const where = group.title.trim() || `блок ${groupIndex + 1}`;

    if (group.title.trim() === "") errors.push(`Название блока обязательно (${where}).`);
    if (group.items.length === 0) errors.push(`В блоке «${where}» нет ни одного пункта.`);

    // Переключатель управляет блоком целиком, поэтому второй в том же блоке
    // означал бы два взаимоисключающих выключателя у одного света.
    const gates = group.items.filter((item) => item.scale === "yes_no").length;
    if (gates > 1) errors.push(`В блоке «${where}» больше одного переключателя.`);

    group.items.forEach((item, itemIndex) => {
      if (item.title.trim() === "") errors.push(`Название пункта обязательно (${where}, пункт ${itemIndex + 1}).`);
      if (draft.sourceSpec) {
        const partial = editableSourceRule(item).partialPoints;
        if (item.scale === "yes_no") errors.push("Переключатели блоков не предусмотрены этой методикой.");
        if (item.scale === "0-1-2" && (!Number.isFinite(partial) || partial < 0 || partial > item.weight)) {
          errors.push(`Баллы за «Частично» для «${item.title.trim() || itemIndex + 1}» должны быть от 0 до ${item.weight}.`);
        }
      }
      if (!Number.isInteger(item.weight) || item.weight < 1) {
        errors.push(`Вес пункта «${item.title.trim() || itemIndex + 1}» должен быть целым числом от единицы.`);
      }
    });

    const titles = group.items.map((item) => item.title.trim().toLowerCase()).filter(Boolean);
    if (new Set(titles).size !== titles.length) {
      errors.push(`В блоке «${where}» есть повторяющиеся пункты.`);
    }
  });

  // Хотя бы один блок должен идти в итог — иначе у проверки не будет итога
  // никогда, а раздел существует ради этой цифры.
  if (draft.groups.length > 0 && !draft.groups.some((group) => group.countsInTotal)) {
    errors.push("Хотя бы один блок должен входить в итог — иначе итог не посчитается.");
  }

  return errors;
}

/** Payload для `portal_save_quality_checklist_tree`. Порядок берётся из положения в списке. */
export function draftToPayload(draft: ChecklistDraft): Record<string, unknown> {
  const source = Boolean(draft.sourceSpec);
  const rows = new Set(draft.groups.flatMap(group => group.items.map(item => item.sourceRule?.row).filter((row): row is number => row !== undefined && row !== 0)));
  let nextRow = -1;
  function serializedRule(item: ItemDraft, index: number): SourceRule {
    const rule = editableSourceRule(item);
    let row = rule.row;
    if (!row) {
      while (rows.has(nextRow)) nextRow--;
      row = nextRow--;
      rows.add(row);
    }
    const partial = item.scale === "0-1-2" ? rule.partialPoints : 0;
    const allowed = item.scale === "0-1-2" ? ["Да", "Нет", "Частично"] : ["Да", "Нет"];
    const unchanged = rule.yesPoints === item.weight && rule.partialPoints === partial && rule.allowed.length === allowed.length && allowed.every(label => rule.allowed.includes(label));
    return { ...rule, row, number: rule.number || index + 1, yesPoints: item.weight,
      partialPoints: partial, allowed: unchanged ? rule.allowed : allowed,
      pointsLabel: unchanged && rule.pointsLabel ? rule.pointsLabel : `Да — ${item.weight}\n${item.scale === "0-1-2" ? `Частично — ${partial}\n` : ""}Нет — 0` };
  }
  const spec = draft.sourceSpec && {
    ...draft.sourceSpec,
    sourceProject: draft.sourceSpec.sourceProject || draft.project,
    blockMax: draft.groups.map(group => group.items.reduce((sum, item) => sum + item.weight, 0)),
    metrics: draft.sourceSpec.metrics.flatMap(metric => {
      // Original coordinator metrics are immutable diagnostics keyed to original rows.
      if (metric.rule) return [metric];
      if (metric.kind === "item") return rows.has(metric.row ?? 0) ? [metric] : [];
      const index = draft.groups.findIndex(group => group.sourceBlock === metric.block);
      return index < 0 ? [] : [{ ...metric, block: index }];
    }),
  };
  return {
    title: draft.title.trim(),
    kind: draft.kind,
    project: draft.project || null,
    ...(spec ? { source_spec: spec } : {}),
    groups: draft.groups.map((group, groupIndex) => ({
      id: group.id,
      title: group.title.trim(),
      counts_in_total: source ? true : group.countsInTotal,
      sort_order: source ? groupIndex : groupIndex + 1,
      items: group.items.map((item, itemIndex) => ({
        id: item.id,
        title: item.title.trim(),
        scale: item.scale,
        weight: item.weight,
        // Переключатель «н/д» не принимает: он не оценка, а вопрос «было или
        // нет», и третьего состояния у него нет.
        allow_na: source || item.scale === "yes_no" ? false : item.allowNa,
        is_critical: source ? false : item.isCritical,
        sort_order: source ? itemIndex : itemIndex + 1,
        ...(source ? { source_rule: serializedRule(item, itemIndex) } : {}),
      })),
    })),
  };
}
