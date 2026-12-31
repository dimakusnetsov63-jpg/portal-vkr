"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePortal } from "@/components/portal/context/PortalContext";
import { Button } from "@/components/portal/ui/Button";
import { Icon } from "@/components/portal/ui/Icon";
import { PageHead } from "@/components/portal/ui/PageHead";
import { Panel } from "@/components/portal/ui/Panel";
import { StatCard } from "@/components/portal/ui/StatCard";
import { EmptyState, ErrorState, SkeletonCards, SkeletonRows } from "@/components/portal/ui/StateViews";
import { activeListOptions, CANDIDATE_STAGES } from "@/lib/portal/candidateOptions";
import { visibleProjectOptions } from "@/lib/auth/projectAccess";
import primitives from "@/components/portal/ui/primitives.module.css";
import { CandidatesTable } from "./CandidatesTable";
import { buildCandidatesCsv } from "./candidatesCsv";
import { filterCandidates } from "./candidateFilters";
import { calculateCandidateMetrics } from "./candidateMetrics";
import styles from "./CandidatesSection.module.css";

const AddCandidateModal = dynamic(() => import("./AddCandidateModal").then(m => m.AddCandidateModal), { ssr: false });
const PAGE_SIZE = 20;

export function CandidatesSection() {
  const {
    realCandidates,
    realCandidatesLoading,
    realCandidatesError,
    refreshRealCandidates,
    addRealCandidate,
    openRealCandidateDrawer,
    listOptions,
    pushToast,
    setContextAction,
    currentUser,
  } = usePortal();

  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [positionFilter, setPositionFilter] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    setContextAction({ label: "Добавить кандидата", onClick: () => setModalOpen(true) });
    return () => setContextAction(null);
  }, [setContextAction]);

  function resetFilters() {
    setSearch("");
    setProjectFilter("");
    setStageFilter("");
    setPositionFilter("");
    setShowArchived(false);
    setVisible(PAGE_SIZE);
  }

  const projectOptions = useMemo(
    () =>
      visibleProjectOptions(
        currentUser.role,
        currentUser.projects,
        activeListOptions(listOptions, "project").map((o) => o.value),
      ),
    [listOptions, currentUser.role, currentUser.projects],
  );
  const positionOptions = useMemo(
    () => activeListOptions(listOptions, "position").map((o) => o.value),
    [listOptions],
  );

  const filtered = useMemo(
    () =>
      filterCandidates(realCandidates, {
        search,
        project: projectFilter,
        stage: stageFilter,
        position: positionFilter,
        showArchived,
      }),
    [realCandidates, search, projectFilter, stageFilter, positionFilter, showArchived],
  );

  const stats = useMemo(() => calculateCandidateMetrics(filtered), [filtered]);

  function exportCsv() {
    const csv = buildCandidatesCsv(filtered);
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vkr-candidates.csv";
    a.click();
    URL.revokeObjectURL(url);
    pushToast("Экспорт сформирован: vkr-candidates.csv");
  }

  const visibleRows = useMemo(() => filtered.slice(0, visible), [filtered, visible]);
  const loadMore = useCallback(() => setVisible(v => v + PAGE_SIZE), []);

  return (
    <>
      <PageHead eyebrow="Подбор">Реестр кандидатов на реальных данных — от прибытия на проект до архивации.</PageHead>

      {realCandidatesLoading ? (
        <SkeletonCards count={3} className={styles.statGrid3} />
      ) : (
        <div className={styles.statGrid3}>
          <StatCard
            value={stats.awaiting.toLocaleString("ru-RU")}
            sublabel={`${stats.awaitingPct}% от выборки`}
            label="Ожидают выхода"
          />
          <StatCard
            value={stats.successful.toLocaleString("ru-RU")}
            sublabel={`${stats.successfulPct}% от выборки`}
            label="Успешно вышли"
          />
          <StatCard
            value={stats.medical.toLocaleString("ru-RU")}
            sublabel={`${stats.medicalPct}% от выборки`}
            label="Есть медкнижка"
          />
        </div>
      )}

      <Panel>
        <div className={primitives.toolbar}>
          <div className={primitives.searchField} style={{ minWidth: 240 }}>
            <Icon name="search" size={16} />
            <input
              type="text"
              data-guide="candidates-search" placeholder="Поиск по ФИО, телефону, telegram, ID, городу"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisible(PAGE_SIZE);
              }}
            />
          </div>
          <select
            className={primitives.select}
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(e.target.value);
              setVisible(PAGE_SIZE);
            }}
          >
            <option value="">Все проекты</option>
            {projectOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            className={primitives.select}
            value={stageFilter}
            onChange={(e) => {
              setStageFilter(e.target.value);
              setVisible(PAGE_SIZE);
            }}
          >
            <option value="">Все стадии</option>
            {CANDIDATE_STAGES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            className={primitives.select}
            value={positionFilter}
            onChange={(e) => {
              setPositionFilter(e.target.value);
              setVisible(PAGE_SIZE);
            }}
          >
            <option value="">Все должности</option>
            {positionOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <label className={primitives.checkLabel}>
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => {
                setShowArchived(e.target.checked);
                setVisible(PAGE_SIZE);
              }}
            />
            Показывать архив
          </label>
          <Button variant="ghost" size="sm" data-guide="candidates-clear" onClick={resetFilters}>
            Сбросить
          </Button>
          <div className={primitives.spacer} />
          <Button size="sm" data-guide="candidates-export" onClick={exportCsv}>
            <Icon name="download" size={14} />
            Экспорт
          </Button>
          <Button variant="primary" size="sm" data-guide="candidates-new" onClick={() => setModalOpen(true)}>
            <Icon name="plus" size={14} />
            Добавить кандидата
          </Button>
        </div>

        {realCandidatesLoading && <SkeletonRows rows={9} />}
        {!realCandidatesLoading && realCandidatesError && <ErrorState onRetry={refreshRealCandidates} />}
        {!realCandidatesLoading &&
          !realCandidatesError &&
          (filtered.length === 0 ? (
            <EmptyState
              title="Кандидаты не найдены"
              text="Измените условия поиска, сбросьте фильтры или добавьте первого кандидата."
              onReset={resetFilters}
            />
          ) : (
            <CandidatesTable
              rows={visibleRows}
              total={filtered.length}
              onRowClick={openRealCandidateDrawer}
              onLoadMore={loadMore}
            />
          ))}
      </Panel>

      {modalOpen && <AddCandidateModal onClose={() => setModalOpen(false)} onSubmit={addRealCandidate} />}
    </>
  );
}
