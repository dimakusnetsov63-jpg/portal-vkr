"use client";

import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { usePortal } from "@/components/portal/context/PortalContext";
import { Button } from "@/components/portal/ui/Button";
import { Icon } from "@/components/portal/ui/Icon";
import { PageHead } from "@/components/portal/ui/PageHead";
import { Panel } from "@/components/portal/ui/Panel";
import { StatCard } from "@/components/portal/ui/StatCard";
import { EmptyState, ErrorState, SkeletonCards, SkeletonRows } from "@/components/portal/ui/StateViews";
import { activeListOptions } from "@/lib/portal/candidateOptions";
import { listChecklists } from "@/lib/supabase/qualityRepo";
import type { QualityChecklistRow, QualityDepartment, QualityKind, QualityReviewWithScores } from "@/lib/supabase/quality.types";
import primitives from "@/components/portal/ui/primitives.module.css";
import styles from "./QualitySection.module.css";
import { ReviewsTable } from "./ReviewsTable";
import { DEPARTMENT_LABELS, kindLabels, QUALITY_KINDS, formatPercent } from "./qualityOptions";
import { activePreset, PERIOD_PRESETS, type QualityTab } from "./qualityFilters";
import { useQualityReviews } from "./useQualityReviews";

const ReviewDrawer = dynamic(() => import("./ReviewDrawer").then(m => m.ReviewDrawer), { ssr: false });
const ManagerReviewForm = dynamic(() => import("./ManagerReviewForm").then(m => m.ManagerReviewForm), { ssr: false });
const ReviewFormModal = dynamic(() => import("./ReviewFormModal").then(m => m.ReviewFormModal), { ssr: false });
const PanelLoading = () => <SkeletonRows rows={8} />;
const ChecklistsPanel = dynamic(() => import("./ChecklistsPanel").then(m => m.ChecklistsPanel), { ssr: false, loading: PanelLoading });
const SummaryPanel = memo(dynamic(() => import("./SummaryPanel").then(m => m.SummaryPanel), { ssr: false, loading: PanelLoading }));

/**
 * Раздел «Контроль качества» — оркестратор.
 *
 * Состояние реестра (фильтры, страница, загрузка списка и показателей)
 * живёт в `useQualityReviews`, здесь остаются композиция, разметка и
 * оверлеи. Разделение сделано под UX-этап: менять оформление раздела не
 * придётся вместе с логикой загрузки.
 */

const TABS: { id: QualityTab; label: string }[] = [
  { id: "reviews", label: "Проверки" },
  { id: "cases", label: "Аудиотека" },
  { id: "archived", label: "Архив" },
  { id: "summary", label: "Сводка" },
  { id: "checklists", label: "Шаблоны" },
];

// Пустое состояние есть у трёх вкладок реестра. У «Шаблонов» своё — оно
// живёт в ChecklistsPanel вместе с их загрузкой.
const EMPTY_STATE: Record<Exclude<QualityTab, "checklists" | "summary">, { title: string; text: string }> = {
  reviews: {
    title: "Проверок не найдено",
    text: "Измените период или фильтры, либо заведите первую проверку.",
  },
  cases: {
    title: "Кейсов пока нет",
    text: "Отметьте удачный звонок как кейс в карточке проверки — он появится здесь.",
  },
  archived: {
    title: "Архив пуст",
    text: "Сюда попадают проверки, убранные из работы: ошибочные, дубли, заведённые не на того сотрудника.",
  },
};

export function QualitySection() {
  const [department,setDepartment]=useState<QualityDepartment>("recruiter");
  return <><PageHead eyebrow="Качество">Контроль качества по подразделениям</PageHead><div className={styles.departmentTabs} role="group" aria-label="Отдел контроля качества">{(Object.keys(DEPARTMENT_LABELS) as QualityDepartment[]).map(d=><button type="button" key={d} aria-pressed={department===d} onClick={()=>setDepartment(d)}>{DEPARTMENT_LABELS[d]}</button>)}</div><DepartmentQuality key={department} department={department}/></>;
}
function DepartmentQuality({department}:{department:QualityDepartment}) {
  const { listOptions, canEdit, setContextAction, pushToast } = usePortal();
  const registry = useQualityReviews(department);
  const { filters, setFilter, summary } = registry;

  const [checklists, setChecklists] = useState<QualityChecklistRow[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<QualityReviewWithScores | null>(null);
  const [openReviewId, setOpenReviewId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const projectOptions = useMemo(
    () => activeListOptions(listOptions, "project").map((option) => option.value),
    [listOptions],
  );

  const reloadChecklists = useCallback(() => {
    void listChecklists(department)
      .then(setChecklists)
      .catch(() => pushToast("Не удалось загрузить шаблоны проверок", "error"));
  }, [pushToast, department]);
  useEffect(() => { reloadChecklists(); }, [reloadChecklists]);

  const editable = canEdit("quality");

  function openNewReview() {
    setEditing(null);
    setFormOpen(true);
  }

  async function downloadExcel() {
    if (!filters.dateFrom || !filters.dateTo) { pushToast("Укажите начало и конец периода", "error"); return; }
    setExporting(true);
    try {
      const { exportQualityXlsx } = await import("./qualityExport");
      await exportQualityXlsx(filters.dateFrom, filters.dateTo);
      pushToast("Excel-выгрузка готова");
    } catch (error) {
      pushToast(error instanceof Error ? error.message : "Не удалось сформировать Excel", "error");
    } finally { setExporting(false); }
  }

  useEffect(() => {
    if (!editable) return;
    setContextAction({ label: "Новая проверка", onClick: openNewReview });
    return () => setContextAction(null);
  }, [setContextAction, editable]);

  // На вкладке шаблонов реестра нет вовсе, поэтому у неё нет ни пустого
  // состояния, ни фильтров, ни показателей: они все про проверки. «Сводка»
  // показывает те же проверки, свёрнутые по сотрудникам, — период, проект и
  // вид ей нужны, а поиск по лиду и постраничный реестр нет.
  const onChecklists = filters.tab === "checklists";
  const onSummary = filters.tab === "summary";
  const sharedFilters = department !== "recruiter";
  const showRegistrySummary = !onChecklists && (!sharedFilters || !onSummary);
  const emptyState =
    filters.tab === "checklists" || filters.tab === "summary" ? null : EMPTY_STATE[filters.tab];
  const current = activePreset(filters);

  return (
    <>
      <p className={primitives.muted}>{department==="recruiter"?"Проверки рекрутеров, прослушка КЦ и самоотказы.":department==="manager"?"Проверки финального собеседования, оформления и работы менеджеров в CRM.":"Проверки координаторов — отдельные шаблоны и статистика."}</p>

      {showRegistrySummary && (registry.summaryLoading ? (
        <SkeletonCards count={5} className={styles.statGrid} />
      ) : registry.summaryFailed ? (
        <ErrorState onRetry={registry.reload} />
      ) : (
        <div className={styles.statGrid}>
          <StatCard icon="shield" value={summary.reviews} label="Проверок за период" />
          <StatCard icon="users" value={summary.employees} label="Сотрудников проверено" />
          <StatCard
            icon="bar"
            value={formatPercent(summary.average)}
            sublabel={summary.scored < summary.reviews
              ? (sharedFilters ? "По оценённым завершённым: " + summary.scored : `по ${summary.scored} из ${summary.reviews}`)
              : undefined}
            label="Средний итог"
          />
          <StatCard icon="heart" value={summary.cases} label="Кейсов в аудиотеку" />
          <StatCard icon="alert" value={summary.critical} label="Критических ошибок" />
        </div>
      ))}

      <Panel>
        <div className={`${primitives.pillTabs} ${styles.registryTabs}`}>
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`${primitives.pillTabButton} ${filters.tab === item.id ? primitives.pillTabButtonActive : ""}`}
              onClick={() => setFilter("tab", item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {onChecklists && <ChecklistsPanel department={department} onChanged={reloadChecklists} />}

        {!onChecklists && (
        <>
        {/*
          Готовые периоды — просьба команды КЦ: они пришли из воронки
          Битрикса и привыкли переключать период кнопкой, а не двумя
          календарями. Календари остались рядом: произвольный диапазон
          кнопками не выразить, и тогда ни одна из них не подсвечена.
        */}
        <div className={styles.periodRow}><div className={`${primitives.seg} ${styles.periodTabs}`}>
          {PERIOD_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`${primitives.segButton} ${current === preset.id ? primitives.segButtonActive : ""}`}
              onClick={() => {
                const range = preset.range();
                registry.setPeriod(range.dateFrom, range.dateTo);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>

        </div>
        <div className={`${primitives.toolbar} ${styles.registryToolbar}`}>
          {(!onSummary || sharedFilters) && (
          <div className={`${primitives.searchField} ${styles.registrySearch}`}>
            <Icon name="search" size={16} />
            <input
              type="text"
              placeholder={department!=="recruiter"?"№ проверки или сотрудник":"Номер лида или сотрудник"}
              aria-label={sharedFilters ? "№ проверки или сотрудник" : undefined}
              value={registry.searchInput}
              onChange={(event) => registry.setSearchInput(event.target.value)}
            />
          </div>
          )}

          <input
            type="date"
            className={primitives.dateInput}
            value={filters.dateFrom}
            onChange={(event) => setFilter("dateFrom", event.target.value)}
          />
          <input
            type="date"
            className={primitives.dateInput}
            value={filters.dateTo}
            onChange={(event) => setFilter("dateTo", event.target.value)}
          />

          <select
            className={primitives.select}
            value={filters.project}
            onChange={(event) => setFilter("project", event.target.value)}
          >
            <option value="">Все проекты</option>
            {projectOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>

          <select
            className={primitives.select}
            value={filters.kind}
            onChange={(event) => setFilter("kind", event.target.value as QualityKind | "")}
          >
            <option value="">Все виды</option>
            {QUALITY_KINDS.map((option) => (
              <option key={option} value={option}>
                {kindLabels(department)[option]}
              </option>
            ))}
          </select>

          <Button variant="ghost" size="sm" data-guide="quality-clear" onClick={registry.resetFilters}>
            Сбросить
          </Button>
          <Button variant="ghost" size="sm" data-guide="quality-export" onClick={downloadExcel} disabled={exporting}>
            <Icon name="download" size={14} />
            {exporting ? "Формируем Excel…" : "Скачать Excel"}
          </Button>
          <div className={primitives.spacer} />
          {editable && (
            <Button variant="primary" size="sm" onClick={openNewReview}>
              <Icon name="plus" size={14} />
              Новая проверка
            </Button>
          )}
        </div>

        {sharedFilters && (
          <div className={styles.coordinatorFilters + " " + styles.registryFacets}>
            <label>
              Город
              <select aria-label="Город" value={filters.city} onChange={event => setFilter("city", event.target.value)}>
                <option value="">Все города</option>
                {registry.cities.map(city => <option key={city}>{city}</option>)}
              </select>
            </label>
            <label>
              Проверяющий
              <select aria-label="Проверяющий" value={filters.reviewer} onChange={event => setFilter("reviewer", event.target.value)}>
                <option value="">Все проверяющие</option>
                {registry.reviewers.map(reviewer => <option key={reviewer}>{reviewer}</option>)}
              </select>
            </label>
          </div>
        )}

        {onSummary && (
          <SummaryPanel
            filters={filters}
            revision={registry.revision}
            rows={registry.summaryRows}
            loading={registry.summaryLoading}
            failed={registry.summaryFailed}
            reload={registry.reload}
          />
        )}

        {!onSummary && registry.loading && <SkeletonRows rows={9} />}
        {!onSummary && !registry.loading && registry.failed && <ErrorState onRetry={registry.reload} />}
        {!onSummary &&
          !registry.loading &&
          !registry.failed &&
          emptyState &&
          (registry.rows.length === 0 ? (
            <EmptyState title={emptyState.title} text={emptyState.text} onReset={registry.resetFilters} />
          ) : (
            <ReviewsTable
              rows={registry.rows}
              total={registry.total}
              page={registry.page}
              pageSize={registry.pageSize}
              onRowClick={setOpenReviewId}
              onPageChange={registry.setPage}
            />
          ))}
        </>
        )}
      </Panel>

      {formOpen && (department!=="recruiter" ? <ManagerReviewForm department={department} checklists={checklists} existing={editing} onClose={()=>{setFormOpen(false);setEditing(null);}} onSaved={registry.reload}/> : (
        <ReviewFormModal
          department={department}
          checklists={checklists}
          existing={editing}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSaved={registry.reload}
        />
      ))}

      {openReviewId && (
        <ReviewDrawer
          reviewId={openReviewId}
          onChanged={registry.reload}
          onClose={() => setOpenReviewId(null)}
          onEdit={(review) => {
            setEditing(review);
            setOpenReviewId(null);
            setFormOpen(true);
          }}
        />
      )}
    </>
  );
}
