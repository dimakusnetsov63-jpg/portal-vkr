"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { listReviewMetrics, listReviews, loadReport } from "@/lib/supabase/qualityRepo";
import type { QualityDepartment, QualityReportRow, QualityReviewMetricsRow, QualityReviewRow } from "@/lib/supabase/quality.types";
import {
  buildReviewFilters,
  defaultFilterState,
  startOfMonth,
  todayIso,
  type QualityFilterState,
} from "./qualityFilters";
import { summarizeReport, summarizeReviewMetrics, type QualitySummary } from "./qualityReport";

/**
 * Состояние реестра проверок: фильтры, страница, две загрузки.
 *
 * Вынесено из `QualitySection` (C3 аудита), чтобы компонент остался
 * композицией и разметкой. Это подготовка к UX-этапу: переделывать
 * оформление раздела не придётся вместе с логикой загрузки, а логику
 * загрузки — вместе с оформлением.
 *
 * Две загрузки живут здесь вместе не случайно: они читают один и тот же
 * период и фильтры, и рассинхронизация «список за одну дату, показатели за
 * другую» — ровно та ошибка, которую легко внести, разнеся их по разным
 * местам. Разное у них одно: страница реестра листается, а сводка считается
 * по всему периоду и от страницы не зависит.
 *
 * Тестами хук не покрыт: в проекте нет ни jsdom, ни Testing Library, и
 * заводить их ради одного хука — отдельное решение (см.
 * `docs/testing/strategy.md`). Поэтому всё, что можно решить без React,
 * вынесено рядом — в `qualityFilters.ts` и `qualityReport.ts`, и вот они
 * покрыты.
 */

const PAGE_SIZE = 25;

export interface QualityReviewsState {
  filters: QualityFilterState;
  /** Меняет одно поле фильтра и возвращает на первую страницу. */
  setFilter: <K extends keyof QualityFilterState>(key: K, value: QualityFilterState[K]) => void;
  /** Обе границы периода разом — для готовых периодов («Неделя», «Квартал», …). */
  setPeriod: (dateFrom: string, dateTo: string) => void;
  resetFilters: () => void;

  rows: QualityReviewRow[];
  total: number;
  page: number;
  pageSize: number;
  setPage: (page: number) => void;

  loading: boolean;
  failed: boolean;
  /** Перечитать текущую страницу — после сохранения или архивации. */
  reload: () => void;

  revision: number;
  summary: QualitySummary;
  summaryLoading: boolean;
  summaryFailed: boolean;
  cities: string[];
  reviewers: string[];
}

export function useQualityReviews(department: QualityDepartment = "recruiter"): QualityReviewsState {
  const modern = department !== "recruiter";
  const [filters, setFilters] = useState<QualityFilterState>(()=>defaultFilterState(department));
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') reload(); };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [reload]);

  const [rows, setRows] = useState<QualityReviewRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const [report, setReport] = useState<QualityReportRow[]>([]);
  const [metrics, setMetrics] = useState<QualityReviewMetricsRow[]>([]);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryFailed, setSummaryFailed] = useState(false);

  /**
   * Любая правка фильтра возвращает на первую страницу: иначе «страница 4»
   * на выборке из двух строк покажет пустоту без объяснений. Сброс живёт
   * здесь, а не в эффекте на изменение фильтров — эффект был бы лишним
   * прогоном рендера ради значения, известного в момент вызова.
   */
  const setFilter = useCallback(
    <K extends keyof QualityFilterState>(key: K, value: QualityFilterState[K]) => {
      setFilters((prev) => ({ ...prev, [key]: value }));
      setPage(0);
    },
    [],
  );

  /**
   * Обе границы периода разом. Через `setFilter` пришлось бы двумя вызовами,
   * и между ними существовало бы состояние «начало от нового периода, конец
   * от старого» — с ним уходил бы лишний запрос за заведомо неверной
   * выборкой.
   */
  const setPeriod = useCallback((dateFrom: string, dateTo: string) => {
    setFilters((prev) => ({ ...prev, dateFrom, dateTo }));
    setPage(0);
  }, []);

  const resetFilters = useCallback(() => {
    setFilters(current => {
      const defaults = defaultFilterState(department);
      return modern ? { ...defaults, tab: current.tab } : defaults;
    });
    setPage(0);
  }, [department, modern]);

  const query = useMemo(() => buildReviewFilters(filters), [filters]);
  const loadRegistry = !modern || (filters.tab !== "summary" && filters.tab !== "checklists");

  const loadPage = useCallback(() => {
    if (!loadRegistry) return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);

    listReviews(query, PAGE_SIZE, page * PAGE_SIZE)
      .then((result) => {
        if (cancelled) return;
        setRows(result.rows);
        setTotal(result.total);
        if (page > 0 && page * PAGE_SIZE >= result.total) setPage(Math.max(0, Math.ceil(result.total / PAGE_SIZE) - 1));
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
  }, [query, page, revision, loadRegistry]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- начальная загрузка и перезагрузка по фильтрам
    return loadPage();
  }, [loadPage]);

  /**
   * Показатели приходят отдельным агрегатом из базы, а не считаются по
   * загруженной странице: «средний итог по 25 строкам» под подписью «за
   * период» вводил бы в заблуждение. От страницы не зависят — только от
   * периода и фильтров.
   */
  useEffect(() => {
    if (modern) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка агрегата за период
    setSummaryLoading(true);

    loadReport(filters.dateFrom, filters.dateTo, filters.project || undefined, filters.kind || undefined, department)
      .then((result) => {
        if (!cancelled) setReport(result);
      })
      .catch(() => {
        if (!cancelled) setReport([]);
      })
      .finally(() => {
        if (!cancelled) setSummaryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [filters.dateFrom, filters.dateTo, filters.project, filters.kind, department, revision, modern]);

  const { dateFrom, dateTo, project, kind, search, onlyCases, showArchived, status } = query;
  const loadMetrics = modern && filters.tab !== "checklists";
  useEffect(() => {
    if (!loadMetrics) return;
    const request = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- начало загрузки для новых фильтров
    setSummaryLoading(true);
    setSummaryFailed(false);
    listReviewMetrics({ department, dateFrom, dateTo, project, kind, search, onlyCases, showArchived, status }, request.signal)
      .then(result => { if (!request.signal.aborted) setMetrics(result); })
      .catch(() => {
        if (request.signal.aborted) return;
        setMetrics([]);
        setSummaryFailed(true);
      })
      .finally(() => { if (!request.signal.aborted) setSummaryLoading(false); });
    return () => request.abort();
  }, [loadMetrics, department, dateFrom, dateTo, project, kind, search, onlyCases, showArchived, status, revision]);

  const summary = useMemo(() => {
    if (!modern) return summarizeReport(report);
    return summarizeReviewMetrics(metrics.filter(row =>
      (!query.city || row.city === query.city) && (!query.reviewer || row.reviewer_name === query.reviewer)));
  }, [modern, report, metrics, query.city, query.reviewer]);

  const cities = useMemo(() => {
    const values = metrics.flatMap(row => row.city ? [row.city] : []);
    if (filters.city) values.push(filters.city);
    return [...new Set(values)].sort((a, b) => a.localeCompare(b, "ru"));
  }, [metrics, filters.city]);
  const reviewers = useMemo(() => {
    const values = metrics.map(row => row.reviewer_name);
    if (filters.reviewer) values.push(filters.reviewer);
    return [...new Set(values)].sort((a, b) => a.localeCompare(b, "ru"));
  }, [metrics, filters.reviewer]);

  return {
    filters,
    setFilter,
    setPeriod,
    resetFilters,
    rows,
    total,
    page,
    pageSize: PAGE_SIZE,
    setPage,
    loading,
    failed,
    reload,
    revision,
    summary,
    summaryLoading,
    summaryFailed,
    cities,
    reviewers,
  };
}

export { startOfMonth, todayIso };
