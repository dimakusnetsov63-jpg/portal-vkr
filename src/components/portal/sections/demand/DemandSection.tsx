"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { cityOptionsFrom } from "@/components/portal/ui/cityOptions";
import { usePortal } from "@/components/portal/context/PortalContext";
import { Button } from "@/components/portal/ui/Button";
import { Icon } from "@/components/portal/ui/Icon";
import { PageHead } from "@/components/portal/ui/PageHead";
import { Panel } from "@/components/portal/ui/Panel";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/portal/ui/StateViews";
import { activeListOptions } from "@/lib/portal/candidateOptions";
import { visibleProjectOptions } from "@/lib/auth/projectAccess";
import { defaultDemandWindow, getWeekRange, isWeekWindow, shiftWindow } from "@/lib/portal/demandWindow";
import { AddDemandModal } from "./AddDemandModal";
import { DemandMatrix } from "./DemandMatrix";
import { DemandToolbar } from "./DemandToolbar";
import { VisibilityMatrixPanel } from "../settings/VisibilityMatrixPanel";
import {
  buildDemandMatrix,
  demandCityGroupKey,
  filterGroupsByCellPredicate,
  getDayColumns,
  listVisibleRows,
} from "./demandAggregate";
import { filterDemandRows } from "./demandFilters";
import { parseDemandParams, serializeDemandParams } from "./demandQueryParams";
import { filterGroupsByRowStatus, type DemandRowStatus } from "./demandRowMeta";
import styles from "./DemandSection.module.css";

type DemandOverviewRow = { project: string; planned_count: number; updated_at: string };

function DemandOverview({ rows }: { rows: DemandOverviewRow[] }) {
  const summary = useMemo(() => {
    const byProject = new Map<string, { total: number; latest: string }>();
    for (const row of rows) {
      const current = byProject.get(row.project);
      const latest = current && current.latest > row.updated_at ? current.latest : row.updated_at;
      byProject.set(row.project, { total: (current?.total ?? 0) + (row.planned_count ?? 0), latest });
    }
    return [...byProject.entries()].map(([project, value]) => ({ project, ...value })).sort((a, b) => b.total - a.total || a.project.localeCompare(b.project, "ru"));
  }, [rows]);
  if (!summary.length) return null;
  const maxTotal = Math.max(...summary.map((item) => item.total), 1);
  const formatUpdated = (iso: string) => new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  return (
    <section aria-label="Сводка обновления потребности" style={{ marginBottom: 20, border: "1px solid var(--border-subtle, #e5e7eb)", borderRadius: 14, padding: 18, background: "var(--surface, #fff)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
        <div><div style={{ fontSize: 16, fontWeight: 700 }}>Потребность по проектам</div><div style={{ color: "var(--text-muted, #6b7280)", fontSize: 12, marginTop: 4 }}>Сумма за выбранный период и последнее обновление данных</div></div>
        <div style={{ color: "var(--text-muted, #6b7280)", fontSize: 12 }}>{summary.length} проектов</div>
      </div>
      <div style={{ display: "grid", gap: 10 }}>
        {summary.map((item) => <div key={item.project} style={{ display: "grid", gridTemplateColumns: "minmax(150px, 1fr) minmax(160px, 2fr) auto", gap: 12, alignItems: "center" }}>
          <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={item.project}>{item.project}</div>
          <div style={{ height: 10, borderRadius: 999, background: "var(--surface-muted, #eef2f7)", overflow: "hidden" }} aria-label={`${item.project}: ${item.total}`}><div style={{ width: `${Math.max((item.total / maxTotal) * 100, item.total ? 2 : 0)}%`, height: "100%", borderRadius: 999, background: "linear-gradient(90deg, #2563eb, #60a5fa)" }} /></div>
          <div style={{ minWidth: 150, textAlign: "right", fontVariantNumeric: "tabular-nums" }}><strong>{item.total}</strong><div style={{ color: "var(--text-muted, #6b7280)", fontSize: 11, marginTop: 2 }}>обновлено {formatUpdated(item.latest)}</div></div>
        </div>)}
      </div>
    </section>
  );
}

export function DemandSection() {
  const {
    demandRows,
    demandLoading,
    demandError,
    demandWindow,
    setDemandWindow,
    refreshDemand,
    upsertDemandCell,
    deleteDemandCell,
    addDemandBulk,
    listOptions,
    demandRowMeta,
    setContextAction,
    currentUser,
  } = usePortal();

  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [positionFilter, setPositionFilter] = useState("");
  const [filledOnly, setFilledOnly] = useState(false);
  const [rowStatusFilter, setRowStatusFilter] = useState<DemandRowStatus | "">("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [collapsedCities, setCollapsedCities] = useState<Record<string, boolean>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [scrollToTodayTick, setScrollToTodayTick] = useState(0);
  const [initializedFromUrl, setInitializedFromUrl] = useState(false);

  useEffect(() => {
    setContextAction({ label: "Добавить потребность", onClick: () => setModalOpen(true) });
    return () => setContextAction(null);
  }, [setContextAction]);

  // Read the initial state from the URL once, after mount.
  useEffect(() => {
    if (initializedFromUrl) return;
    const parsed = parseDemandParams(searchParams);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from the URL on mount
    if (parsed.project) setProjectFilter(parsed.project);
    if (parsed.city) setCityFilter(parsed.city);
    if (parsed.position) setPositionFilter(parsed.position);
    if (parsed.q) setSearch(parsed.q);
    if (parsed.filled !== undefined) setFilledOnly(parsed.filled);
    if (parsed.rowStatus) setRowStatusFilter(parsed.rowStatus);
    if (parsed.from && parsed.to) setDemandWindow({ from: parsed.from, to: parsed.to });
    setInitializedFromUrl(true);
  }, [initializedFromUrl, searchParams, setDemandWindow]);

  // Keep the URL in sync with the current filters/window, once initialized.
  useEffect(() => {
    if (!initializedFromUrl) return;
    const params = serializeDemandParams({
      section: "demand",
      project: projectFilter,
      city: cityFilter,
      position: positionFilter,
      q: search,
      filled: filledOnly,
      from: demandWindow.from,
      to: demandWindow.to,
      rowStatus: rowStatusFilter,
    });
    // Filters are applied locally. Keep deep links without a server navigation per keystroke.
    const query = "?" + params.toString();
    if (window.location.pathname === pathname && window.location.search !== query) {
      window.history.replaceState(null, "", pathname + query + window.location.hash);
    }
  }, [
    initializedFromUrl,
    projectFilter,
    cityFilter,
    positionFilter,
    search,
    filledOnly,
    rowStatusFilter,
    demandWindow,
    pathname,
  ]);

  const projectOptions = useMemo(
    () =>
      visibleProjectOptions(
        currentUser.role,
        currentUser.projects,
        activeListOptions(listOptions, "project").map((o) => o.value),
      ),
    [listOptions, currentUser.role, currentUser.projects],
  );
  const cityOptions = useMemo(() => cityOptionsFrom(demandRows.filter(r=>!projectFilter||r.project===projectFilter).map(r=>r.city)), [demandRows,projectFilter]);
  const positionOptions = useMemo(() => activeListOptions(listOptions, "position").map((o) => o.value), [listOptions]);

  const filtered = useMemo(
    () => filterDemandRows(demandRows, { search, project: projectFilter, city: cityFilter, position: positionFilter }),
    [demandRows, search, projectFilter, cityFilter, positionFilter],
  );

  const visible = useMemo(() => listVisibleRows(filtered), [filtered]);
  const matrix = useMemo(() => buildDemandMatrix(filtered), [filtered]);
  const columns = useMemo(() => getDayColumns(demandWindow.from, demandWindow.to), [demandWindow]);

  const groupedRaw = useMemo(() => {
    const byProject = new Map<string, Map<string, string[]>>();
    for (const { project, city, position } of visible) {
      if (!byProject.has(project)) byProject.set(project, new Map());
      const byCity = byProject.get(project)!;
      if (!byCity.has(city)) byCity.set(city, []);
      byCity.get(city)!.push(position);
    }
    return Array.from(byProject.entries()).map(([project, byCity]) => ({
      project,
      cities: Array.from(byCity.entries()).map(([city, positions]) => ({ city, positions })),
    }));
  }, [visible]);

  const groupedByCell = useMemo(
    () => (filledOnly ? filterGroupsByCellPredicate(groupedRaw, matrix, (v) => v > 0) : groupedRaw),
    [groupedRaw, matrix, filledOnly],
  );

  const grouped = useMemo(
    () => (rowStatusFilter ? filterGroupsByRowStatus(groupedByCell, demandRowMeta, rowStatusFilter) : groupedByCell),
    [groupedByCell, demandRowMeta, rowStatusFilter],
  );

  const filtersActive = Boolean(search || projectFilter || cityFilter || positionFilter || filledOnly || rowStatusFilter);

  function resetFilters() {
    setSearch("");
    setProjectFilter("");
    setCityFilter("");
    setPositionFilter("");
    setFilledOnly(false);
    setRowStatusFilter("");
  }

  function toggleCollapsed(project: string) {
    setCollapsed((prev) => ({ ...prev, [project]: !prev[project] }));
  }

  function toggleCityCollapsed(project: string, city: string) {
    const key = demandCityGroupKey(project, city);
    setCollapsedCities((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function expandAll() {
    setCollapsed({});
    setCollapsedCities({});
  }

  function collapseAll() {
    setCollapsed(Object.fromEntries(groupedRaw.map((g) => [g.project, true])));
  }

  function handleToday() {
    setDemandWindow(defaultDemandWindow());
    setScrollToTodayTick((t) => t + 1);
  }

  function currentWeekBase() {
    return isWeekWindow(demandWindow) ? demandWindow : getWeekRange();
  }

  function handlePrevWeek() {
    setDemandWindow(shiftWindow(currentWeekBase(), -7));
  }

  function handleNextWeek() {
    setDemandWindow(shiftWindow(currentWeekBase(), 7));
  }

  function handleCurrentWeek() {
    setDemandWindow(getWeekRange());
  }

  function handleSaveCell(project: string, city: string, position: string, dateIso: string, next: number | null) {
    return next === null
      ? deleteDemandCell(project, city, position, dateIso)
      : upsertDemandCell(project, city, position, dateIso, next);
  }

  return (
    <>
      <PageHead eyebrow="Планирование">Матрица потребности в персонале по проектам, городам, должностям и датам.</PageHead>\n\n      <DemandOverview rows={demandRows} />

      {currentUser.role === "admin" && <VisibilityMatrixPanel />}

      <Panel>
        <DemandToolbar
          search={search}
          onSearchChange={setSearch}
          project={projectFilter}
          onProjectChange={setProjectFilter}
          projectOptions={projectOptions}
          city={cityFilter}
          onCityChange={setCityFilter}
          cityOptions={cityOptions}
          position={positionFilter}
          onPositionChange={setPositionFilter}
          positionOptions={positionOptions}
          filledOnly={filledOnly}
          onFilledOnlyChange={setFilledOnly}
          rowStatus={rowStatusFilter}
          onRowStatusChange={setRowStatusFilter}
          onReset={resetFilters}
          onAdd={() => setModalOpen(true)}
          onToday={handleToday}
          onPrevWeek={handlePrevWeek}
          onCurrentWeek={handleCurrentWeek}
          onNextWeek={handleNextWeek}
          onExpandAll={expandAll}
          onCollapseAll={collapseAll}
        />

        {demandLoading && <SkeletonRows rows={8} />}
        {!demandLoading && demandError && <ErrorState onRetry={refreshDemand} />}
        {!demandLoading &&
          !demandError &&
          (grouped.length === 0 ? (
            filtersActive ? (
              <EmptyState
                title="Ничего не найдено"
                text="Попробуйте изменить фильтры или сбросить поиск."
                onReset={resetFilters}
              />
            ) : (
              <>
                <EmptyState title="Потребность ещё не выставлена" text="Добавьте первый проект, город и период." />
                <div className={styles.emptyAction}>
                  <Button variant="primary" size="sm" onClick={() => setModalOpen(true)}>
                    <Icon name="plus" size={14} />
                    Добавить потребность
                  </Button>
                </div>
              </>
            )
          ) : (
            <DemandMatrix
              grouped={grouped}
              columns={columns}
              matrix={matrix}
              collapsed={collapsed}
              onToggleCollapse={toggleCollapsed}
              collapsedCities={collapsedCities}
              onToggleCityCollapse={toggleCityCollapsed}
              onSaveCell={handleSaveCell}
              scrollToTodaySignal={scrollToTodayTick}
            />
          ))}
      </Panel>

      {modalOpen && <AddDemandModal onClose={() => setModalOpen(false)} onSubmit={addDemandBulk} />}
    </>
  );
}
