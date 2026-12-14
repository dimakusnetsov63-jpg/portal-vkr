"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { listReviewMetrics, listReviewSummary, listReviews, loadReport } from "@/lib/supabase/qualityRepo";
import type { QualityDepartment, QualityReportRow, QualityReviewMetricsRow, QualityReviewRow, QualitySummaryRow } from "@/lib/supabase/quality.types";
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
const SEARCH_DELAY_MS = 220;
type PeriodData =
  | { kind: "metrics"; rows: QualityReviewMetricsRow[] }
  | { kind: "summary"; rows: QualitySummaryRow[] };

export interface QualityReviewsState {
  filters: QualityFilterState;
  searchInput: string;
  setSearchInput: (value: string) => void;
  summaryRows: QualitySummaryRow[];
  /** Меняет одно поле фильтра и возвращает на первую страницу. */
  setFilter: <K extends Exclude<keyof QualityFilterState, "search">>(key: K, value: QualityFilterState[K]) => void;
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
  const [searchInput, setSearchInput] = useState("");
  const pendingSearch = searchInput.trim() !== filters.search;
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    if (!pendingSearch) return;
    const commit = () => {
      setFilters(prev => ({ ...prev, search: searchInput.trim() }));
      setPage(0);
    };
    const timer = window.setTimeout(commit, searchInput.trim() ? SEARCH_DELAY_MS : 0);
    return () => window.clearTimeout(timer);
  }, [pendingSearch, searchInput]);

  const onChecklists = filters.tab === "checklists";
  useEffect(() => {
    if (onChecklists) return;
    let lastRefresh = -Infinity;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const now = performance.now();
      if (now - lastRefresh < 250) return; // focus и visibilitychange часто приходят вместе
      lastRefresh = now;
      reload();
    };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload, onChecklists]);

  const [rows, setRows] = useState<QualityReviewRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const [report, setReport] = useState<QualityReportRow[]>([]);
  const [period, setPeriodData] = useState<PeriodData>({ kind: "metrics", rows: [] });
  const metrics = period.rows;
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryFailed, setSummaryFailed] = useState(false);

  /**
   * Любая правка фильтра возвращает на первую страницу: иначе «страница 4»
   * на выборке из двух строк покажет пустоту без объяснений. Сброс живёт
   * здесь, а не в эффекте на изменение фильтров — эффект был бы лишним
   * прогоном рендера ради значения, известного в момент вызова.
   */
  const setFilter = useCallback(
    <K extends Exclude<keyof QualityFilterState, "search">>(key: K, value: QualityFilterState[K]) => {
      setFilters((prev) => ({ ...prev, search: searchInput.trim(), [key]: value }));
      setPage(0);
    },
    [searchInput],
  );

  /**
   * Обе границы периода разом. Через `setFilter` пришлось бы двумя вызовами,
   * и между ними существовало бы состояние «начало от нового периода, конец
   * от старого» — с ним уходил бы лишний запрос за заведомо неверной
   * выборкой.
   */
  const setPeriod = useCallback((dateFrom: string, dateTo: string) => {
    setFilters((prev) => ({ ...prev, search: searchInput.trim(), dateFrom, dateTo }));
    setPage(0);
  }, [searchInput]);

  const resetFilters = useCallback(() => {
    setSearchInput("");
    setFilters(current => {
      const defaults = defaultFilterState(department);
      return modern ? { ...defaults, tab: current.tab } : defaults;
    });
    setPage(0);
  }, [department, modern]);

  const query = useMemo(() => buildReviewFilters(filters), [filters]);
  const onSummary = filters.tab === "summary";
  const loadRegistry = !onChecklists && !onSummary;

  useEffect(() => {
    if (!loadRegistry) return;
    const request = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка страницы при смене фильтров
    setLoading(true);
    setFailed(false);
    listReviews(query, PAGE_SIZE, page * PAGE_SIZE, request.signal)
      .then((result) => {
        if (request.signal.aborted) return;
        setRows(result.rows);
        setTotal(result.total);
        if (page > 0 && page * PAGE_SIZE >= result.total) setPage(Math.max(0, Math.ceil(result.total / PAGE_SIZE) - 1));
      })
      .catch(() => { if (!request.signal.aborted) setFailed(true); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [query, page, revision, loadRegistry]);

  /**
   * Показатели приходят отдельным агрегатом из базы, а не считаются по
   * загруженной странице: «средний итог по 25 строкам» под подписью «за
   * период» вводил бы в заблуждение. От страницы не зависят — только от
   * периода и фильтров.
   */
  useEffect(() => {
    if (modern || onChecklists) return;
    const request = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка агрегата за период
    setSummaryLoading(true);
    setSummaryFailed(false);
    loadReport(filters.dateFrom, filters.dateTo, filters.project || undefined, filters.kind || undefined, department, request.signal)
      .then(result => { if (!request.signal.aborted) setReport(result); })
      .catch(() => { if (!request.signal.aborted) setSummaryFailed(true); })
      .finally(() => { if (!request.signal.aborted) setSummaryLoading(false); });
    return () => request.abort();
  }, [filters.dateFrom, filters.dateTo, filters.project, filters.kind, department, revision, modern, onChecklists]);

  const { dateFrom, dateTo, project, kind, search, onlyCases, showArchived, status } = query;
  const loadMetrics = modern && !onChecklists;
  useEffect(() => {
    if (!loadMetrics) return;
    const request = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- начало загрузки для новых фильтров
    setSummaryLoading(true);
    setSummaryFailed(false);
    const scope = { department, dateFrom, dateTo, project, kind, search, onlyCases, showArchived, status };
    const result: Promise<PeriodData> = onSummary
      ? listReviewSummary(scope, request.signal).then(rows => ({ kind: "summary", rows }))
      : listReviewMetrics(scope, request.signal).then(rows => ({ kind: "metrics", rows }));
    result
      .then(data => { if (!request.signal.aborted) setPeriodData(data); })
      .catch(() => {
        if (request.signal.aborted) return;
        setPeriodData({ kind: "metrics", rows: [] });
        setSummaryFailed(true);
      })
      .finally(() => { if (!request.signal.aborted) setSummaryLoading(false); });
    return () => request.abort();
  }, [loadMetrics, onSummary, department, dateFrom, dateTo, project, kind, search, onlyCases, showArchived, status, revision]);

  // Сводка и выпадающие списки используют одну выборку за период.
  const summaryRows = useMemo(() => {
    if (!onSummary || period.kind !== "summary") return [];
    return period.rows.filter(row =>
      (!query.city || row.city === query.city) && (!query.reviewer || row.reviewer_name === query.reviewer));
  }, [onSummary, period, query.city, query.reviewer]);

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
    searchInput,
    setSearchInput,
    summaryRows,
    setFilter,
    setPeriod,
    resetFilters,
    rows,
    total,
    page,
    pageSize: PAGE_SIZE,
    setPage,
    loading: loading || pendingSearch,
    failed,
    reload,
    revision,
    summary,
    summaryLoading: summaryLoading || (modern && (pendingSearch || (!summaryFailed && onSummary !== (period.kind === "summary")))),
    summaryFailed,
    cities,
    reviewers,
  };
}

export { startOfMonth, todayIso };
