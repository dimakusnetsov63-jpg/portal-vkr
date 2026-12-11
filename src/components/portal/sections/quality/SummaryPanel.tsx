"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/portal/ui/Badge";
import { useHorizontalScrollSync } from "@/components/portal/ui/useHorizontalScrollSync";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/portal/ui/StateViews";
import {
  listReviews,
  listQualityGroupTitles,
  listCriterionAnswers,
  type QualityCriterionAnswer,
  loadObjectionStats,
  loadReport,
  loadReportByGroup,
  loadReportByMonth,
  loadScoreDistribution,
} from "@/lib/supabase/qualityRepo";
import type {
  QualityReviewRow,
  QualityBucketRow,
  QualityGroupReportRow,
  QualityMonthRow,
  QualityObjectionRow,
  QualityReportRow,
} from "@/lib/supabase/quality.types";
import primitives from "@/components/portal/ui/primitives.module.css";
import styles from "./QualitySection.module.css";
import { formatPercent, scoreTone } from "./qualityOptions";
import { buildReviewFilters, type QualityFilterState } from "./qualityFilters";
import { blockSnapshotTitles, reviewEmployeeKey } from "./qualityReport";
import { blockColumns, buildSummary, summaryTotals } from "./qualitySummary";
import { BlockBars } from "./BlockBars";
import { TrendLine } from "./TrendLine";
import {
  distributionBars,
  employeeBars,
  employeeRanking,
  objectionBars,
  projectBars,
  teamBars,
  trendSeries,
} from "./summaryChart";
import { kindLabels } from "./qualityOptions";

/**
 * Сводка по сотрудникам за период — то, что в рабочих таблицах называлось
 * «Сводная по рекрутерам».
 *
 * Одиннадцать метрик, которые просила команда, складываются из двух
 * серверных агрегатов: общий процент из `portal_quality_report`, проценты по
 * блокам из `portal_quality_report_by_group`. Новых полей под них заводить не
 * пришлось — уточнение 21 августа показало, что каждая метрика это блок
 * целиком.
 *
 * Вся арифметика — в `qualitySummary.ts` и покрыта тестами. Здесь только
 * загрузка и разметка: складывать проценты «на глаз» в компоненте значило бы
 * повторить BUG-03, где средний взвешивали не на то поле и цифра на главном
 * экране тихо врала.
 */
export function SummaryPanel({ filters, revision }: { filters: QualityFilterState; revision: number }) {
  return filters.department !== "recruiter" ? <CoordinatorSummary key={filters.department} filters={filters} revision={revision} /> : <LegacySummary filters={filters} revision={revision} />;
}

function LegacySummary({ filters, revision }: { filters: QualityFilterState; revision: number }) {
  const [callReport, setCallReport] = useState<QualityReportRow[]>([]);
  const [refusalReport, setRefusalReport] = useState<QualityReportRow[]>([]);
  const [groups, setGroups] = useState<QualityGroupReportRow[]>([]);
  const [months, setMonths] = useState<QualityMonthRow[]>([]);
  const [buckets, setBuckets] = useState<QualityBucketRow[]>([]);
  const [objections, setObjections] = useState<QualityObjectionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  /** Сотрудник, раскрытый в разрезе по блокам. Строка сводки — вход в него. */
  const [openEmployee, setOpenEmployee] = useState<string | null>(null);

  const { scrollRef, fakeRef, innerWidth } = useHorizontalScrollSync();

  const { dateFrom, dateTo, project, kind, department } = filters;

  const load = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);

    const wanted = kind === "" ? undefined : kind;
    // Виды запрашиваются раздельно: команда просила видеть счётчик прослушек
    // КЦ и самоотказов по отдельности, а одним запросом их потом не
    // разделить — агрегат отдаёт сумму.
    Promise.all([
      wanted === "refusal" ? [] : loadReport(dateFrom, dateTo, project || undefined, "call", department),
      wanted === "call" ? [] : loadReport(dateFrom, dateTo, project || undefined, "refusal", department),
      loadReportByGroup(dateFrom, dateTo, project || undefined, wanted, undefined, department),
      loadReportByMonth(dateFrom, dateTo, project || undefined, wanted, department),
      loadScoreDistribution(dateFrom, dateTo, project || undefined, wanted, department),
      loadObjectionStats(dateFrom, dateTo, project || undefined, wanted, department),
    ])
      .then(([call, refusal, byGroup, byMonth, byBucket, byObjection]) => {
        if (cancelled) return;
        setCallReport(call);
        setRefusalReport(refusal);
        setGroups(byGroup);
        setMonths(byMonth);
        setBuckets(byBucket);
        setObjections(byObjection);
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
  }, [dateFrom, dateTo, project, kind, department, revision]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- загрузка агрегатов за период
    return load();
  }, [load]);

  const rows = useMemo(() => buildSummary({ callReport, refusalReport, groups }), [callReport, refusalReport, groups]);
  const blocks = useMemo(() => blockColumns(groups), [groups]);
  const totals = useMemo(() => summaryTotals(rows, blocks), [rows, blocks]);

  const selected = useMemo(
    () => rows.find((row) => row.employee === openEmployee) ?? null,
    [rows, openEmployee],
  );

  if (loading) return <SkeletonRows rows={8} />;
  if (failed) return <ErrorState onRetry={load} />;
  if (rows.length === 0) {
    return (
      <EmptyState
        title="За период нет проверок"
        text="Измените период или фильтры — сводка строится по завершённым проверкам."
      />
    );
  }

  return (
    <div className={primitives.tableWrap}>
      <p className={styles.fieldNote} style={{ padding: "0 var(--sp-2) var(--sp-2)" }}>
        Считаются только завершённые проверки. Блоки сводятся по названию: одноимённый блок разных проектов — одна
        колонка. Блок «Возражения» в общий процент не входит — так было в рабочих таблицах.
      </p>

      {/*
        Разрез по блокам стоит выше таблицы намеренно. Таблица отвечает на
        «сколько», а этот график — на «чему учить»: слабые блоки сверху.
        Второй вопрос важнее, и до него не должно приходиться доскроллить.
      */}
      {selected ? (
        <BlockBars
          bars={employeeBars(selected, totals, blocks)}
          caption={`${selected.employee} — по блокам, засечка показывает среднее по команде`}
          showBaseline
        />
      ) : (
        <BlockBars bars={teamBars(totals, blocks)} caption="Вся команда по блокам — слабое сверху" />
      )}

      {selected && (
        <button type="button" className={styles.chartBack} onClick={() => setOpenEmployee(null)}>
          ← Вернуться к команде
        </button>
      )}

      {/*
        Дальше графики, которые отвечают на другие вопросы: кто именно
        слабее, где слабее проект и ровно ли распределена команда. Все
        строятся из тех же загруженных агрегатов — ни одного зашитого числа.
      */}
      <div className={styles.chartGrid}>
        <BlockBars
          bars={employeeRanking(rows, totals)}
          caption="Сотрудники по общему проценту"
          hint="Число проверок рядом с именем — не украшение: 100% по двум прослушкам и 85% по сорока это разные вещи."
          order="keep"
          showBaseline
        />

        <BlockBars
          bars={projectBars(callReport)}
          caption="Проекты по общему проценту"
          hint="У каждого проекта свой чек-лист, поэтому проценты считаются по разным наборам критериев. Внутри проекта цифры сопоставимы, между проектами это ориентир, а не приговор."
          order="keep"
        />

        <BlockBars
          bars={distributionBars(buckets)}
          caption="Как распределены проверки"
          hint="Доля проверок в каждом диапазоне итога. Отвечает на то, что среднее прячет: «82% по команде» — это все звонки ровные или половина по 100, а половина по 60."
          order="keep"
          tone="neutral"
        />
      </div>

      {/*
        Единственный график раздела не про наших людей, а про кандидатов.
        Стоит отдельно от остальных и во всю ширину: формулировки возражений
        длинные, а вопрос, на который он отвечает, другого рода.
      */}
      <BlockBars
        bars={objectionBars(objections)}
        caption="Что говорят кандидаты"
        hint="Длина полосы — как часто звучит возражение. Рядом число случаев и средний итог проверок, где оно встретилось: возражение, которое звучит часто и отрабатывается слабо, — это задача, а не наблюдение. По пяти случаям выводов не делают, поэтому число стоит рядом с процентом. Виды проверки здесь сложены в один ряд, а смысл у них разный: в самоотказе возражение — причина отказа, в прослушке КЦ — то, что прозвучало в разговоре. Чтобы читать их отдельно, выберите вид проверки в фильтре."
        order="keep"
        tone="neutral"
      />

      <TrendLine
        series={trendSeries(months, kindLabels(department))}
        caption="Динамика по месяцам"
        hint="Шкала всегда от 0 до 100: подбор границ по данным превратил бы разницу в три пункта в обвал. Под линией — числа и количество проверок за каждый месяц."
      />

      <div className={`${primitives.tableScroll} scroll-x`} ref={scrollRef}>
        <table className={`${primitives.table} ${primitives.tableClickable} ${styles.table}`}>
          <thead>
            <tr>
              <th className={primitives.colSticky} style={{ width: 200 }}>
                Сотрудник
              </th>
              <th>{department==='recruiter'?'Прослушек КЦ':'Проверок'}</th>
              <th>Самоотказов</th>
              <th>Общий %</th>
              {blocks.map((block) => (
                <th key={block.title}>
                  {block.title}
                  {!block.countsInTotal && <span className={styles.groupNote}>не в итог</span>}
                </th>
              ))}
              <th>Кейсов</th>
              <th>Критических</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              // Клик по строке раскрывает разрез по блокам этого сотрудника:
              // именно за этим в сводку и приходят — понять, на чём человек
              // теряет, а не только сколько у него процентов.
              <tr
                key={row.employee}
                data-selected={row.employee === openEmployee || undefined}
                onClick={() => setOpenEmployee(row.employee === openEmployee ? null : row.employee)}
              >
                <td className={primitives.colSticky}>
                  <div className={primitives.nameCell}>{row.employee}</div>
                </td>
                <td className={primitives.mono}>{row.callReviews || "—"}</td>
                <td className={primitives.mono}>{row.refusalReviews || "—"}</td>
                <td>
                  <Badge color={scoreTone(row.overall)}>{formatPercent(row.overall)}</Badge>
                </td>
                {blocks.map((block) => (
                  <td key={block.title} className={primitives.muted}>
                    {formatPercent(row.byBlock[block.title] ?? null)}
                  </td>
                ))}
                <td className={primitives.mono}>{row.cases || "—"}</td>
                <td className={primitives.mono}>{row.critical || "—"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className={styles.summaryTotal}>
              <td className={primitives.colSticky}>
                <div className={primitives.nameCell}>{totals.employee}</div>
              </td>
              <td className={primitives.mono}>{totals.callReviews}</td>
              <td className={primitives.mono}>{totals.refusalReviews}</td>
              <td>
                <Badge color={scoreTone(totals.overall)}>{formatPercent(totals.overall)}</Badge>
              </td>
              {blocks.map((block) => (
                <td key={block.title}>{formatPercent(totals.byBlock[block.title] ?? null)}</td>
              ))}
              <td className={primitives.mono}>{totals.cases}</td>
              <td className={primitives.mono}>{totals.critical}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className={`${primitives.hscrollFake} scroll-x`} ref={fakeRef}>
        <div className={primitives.hscrollFakeInner} style={{ width: `${innerWidth}px` }} />
      </div>
    </div>
  );
}

function coordinatorStats(rows: QualityReviewRow[]) {
  const scores = rows.flatMap(r => r.total_score === null ? [] : [Number(r.total_score)]).sort((a,b)=>a-b);
  const n = scores.length;
  return { count: rows.length, scored: n, average: n ? scores.reduce((a,b)=>a+b,0)/n : null,
    median: n ? (scores[Math.floor((n-1)/2)]+scores[Math.floor(n/2)])/2 : null,
    zero: scores.filter(v=>v===0).length, low: scores.filter(v=>v<60).length,
    people: new Set(rows.map(reviewEmployeeKey)).size };
}
function CoordinatorSummary({filters,revision}:{filters:QualityFilterState;revision:number}) {
  const [rows,setRows]=useState<QualityReviewRow[]>([]);
  const [loading,setLoading]=useState(true);
  const [failed,setFailed]=useState(false);
  const [tab,setTab]=useState<"overview"|"employees"|"projects"|"compare"|"criteria">("overview");
  const [detail,setDetail]=useState<QualityCriterionAnswer[]>([]);
  const [detailBusy,setDetailBusy]=useState(false);
  const [detailError,setDetailError]=useState(false);
  const [detailKey,setDetailKey]=useState("");
  const [blockNames,setBlockNames]=useState<Map<string,string>>(() => new Map());
  const [block,setBlock]=useState("");
  const [openPerson,setOpenPerson]=useState("");
  const [compareSearch,setCompareSearch]=useState("");
  const [selected,setSelected]=useState<string[]>([]);
  const [sort,setSort]=useState("average");
  const {department}=filters;
  const manager=department==="manager";
  const query = useMemo(() => buildReviewFilters(filters), [filters]);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const request = new AbortController();
    setLoading(true);setFailed(false);
    async function run(){
      const all:QualityReviewRow[]=[];
      for(let offset=0;;){
        const page=await listReviews(query,200,offset,request.signal);
        if(request.signal.aborted)return;
        all.push(...page.rows);offset+=page.rows.length;
        if(!page.rows.length||offset>=page.total)break;
      }
      setRows(all);
    }
    void run().catch(()=>{if(!request.signal.aborted)setFailed(true);})
      .finally(()=>{if(!request.signal.aborted)setLoading(false);});
    return ()=>request.abort();
  },[query,revision,refresh]);
  const filtered = rows;
  const total=coordinatorStats(filtered);
  const fmt=(n:number|null)=>n===null?"—":n.toFixed(1);
  const pct=(n:number|null)=>n===null?"—":fmt(n)+"%";
  const group=(rowKey:(r:QualityReviewRow)=>string, displayName=rowKey)=>{
    const map=new Map<string,QualityReviewRow[]>();
    for (const row of filtered) {
      const key = rowKey(row);
      const items = map.get(key);
      if (items) items.push(row);
      else map.set(key, [row]);
    }
    return [...map].map(([key,items])=>({key,name:displayName(items[0]),items,...coordinatorStats(items)})).sort((a,b)=>(sort==="count"?b.count-a.count:sort==="zero"?b.zero-a.zero:sort==="name"?a.name.localeCompare(b.name,"ru"):sort==="lowest"?(a.average??101)-(b.average??101):(b.average??-1)-(a.average??-1))||a.name.localeCompare(b.name,"ru"));
  };
  const employees=group(reviewEmployeeKey, r=>r.employee_name), projects=group(r=>r.project);
  const selectedEmployees = employees.filter(employee => selected.includes(employee.key));
  const selectedKeys = selectedEmployees.map(employee => employee.key);
  const observed=[...new Set(filtered.map(r=>r.review_date.slice(0,7)))].sort();
  const months:string[]=[];
  if(observed.length){const d=new Date(observed[0]+"-01T00:00:00Z");while(d.toISOString().slice(0,7)<=observed[observed.length-1]){months.push(d.toISOString().slice(0,7));d.setUTCMonth(d.getUTCMonth()+1);}}
  const monthLabel=(m:string)=>new Intl.DateTimeFormat("ru",{month:"short",year:"2-digit",timeZone:"UTC"}).format(new Date(m+"-01T00:00:00Z"));
  const series=(name:string,items:QualityReviewRow[],key=name)=>({kind:key,label:name,points:months.map(month=>{const stat=coordinatorStats(items.filter(r=>r.review_date.startsWith(month)));return {month,label:monthLabel(month),value:stat.average,reviews:stat.count};})});
  const bars=(items:ReturnType<typeof group>)=>items.map(r=>({id:r.key,label:r.name,value:r.average,note:r.count+" проверок",baseline:total.average,delta:r.average===null||total.average===null?null:r.average-total.average}));
  const table=(items:ReturnType<typeof group>)=><div className={styles.coordinatorTable}><table className={primitives.table}><thead><tr><th>Название</th><th>Проверок</th><th>Средний балл</th><th>Медиана</th><th>Нулевых</th><th>Ниже 60</th><th>Сотрудников</th><th>Отклонение, п.п.</th></tr></thead><tbody>{items.map(r=><tr key={r.key}><td>{r.name}{r.scored<3&&<small> · мало данных</small>}</td><td>{r.count}</td><td><Badge color={scoreTone(r.average)}>{fmt(r.average)}</Badge></td><td>{fmt(r.median)}</td><td>{r.zero}</td><td>{r.low}</td><td>{r.people}</td><td>{fmt(r.average===null||total.average===null?null:r.average-total.average)}</td></tr>)}</tbody></table></div>;
  const detailScope=JSON.stringify([revision,filtered.map(r=>[r.id,r.version]).sort()]);
  const blockIds = useMemo(() => [...new Set(filtered.flatMap(row => Object.entries(row.group_scores ?? {})
    .filter(([, score]) => Number.isFinite(score))
    .map(([id]) => id)))], [filtered]);
  useEffect(()=>{
    if(tab!=="criteria"||loading||failed)return;
    const request = new AbortController();
    async function run(){
      setDetailBusy(true);setDetailError(false);setDetailKey("");
      try{
        const result = await listCriterionAnswers(filtered.map(row => row.id), request.signal);
        if (request.signal.aborted) return;
        const names = blockSnapshotTitles(filtered, result);
        const missing = blockIds.filter(id => !names.has(id));
        if (missing.length) {
          // Сбой чтения названий не должен скрывать оценки.
          const fallback = await listQualityGroupTitles(missing, request.signal).catch(() => null);
          if (fallback) for (const [id, title] of fallback) names.set(id, title);
        }
        if(!request.signal.aborted){setDetail(result);setBlockNames(names);setDetailKey(detailScope);}
      }catch{if(!request.signal.aborted)setDetailError(true);}
      finally{if(!request.signal.aborted)setDetailBusy(false);}
    }
    void run();
    return ()=>request.abort();
  },[tab,loading,failed,detailScope,filtered,blockIds]);
  const questions=new Map<string,{title:string;group:string;count:number;zero:number;one:number;two:number}>();
  const answeredReviews = new Set<string>();
  if(detailKey===detailScope)for(const score of detail){
    answeredReviews.add(score.review_id);
    const key=JSON.stringify([score.item_id,score.item_title,score.group_title]);
    const q=questions.get(key)??{title:score.item_title,group:score.group_title,count:0,zero:0,one:0,two:0};
    q.count++;if(score.value===0)q.zero++;else if(score.value===1)q.one++;else q.two++;questions.set(key,q);
  }
  const blockStats=(id:string,items:QualityReviewRow[])=>{
    const values=items.flatMap(r=>{const v=r.group_scores?.[id];return typeof v==="number"&&Number.isFinite(v)?[v]:[];});
    return {count:values.length,average:values.length?values.reduce((a,b)=>a+b,0)/values.length:null,zero:values.filter(v=>v===0).length,low:values.filter(v=>v<60).length};
  };
  const blockRows=blockIds.map(id=>({id,...blockStats(id,filtered)})).sort((a,b)=>(a.average??101)-(b.average??101));
  const activeBlock=blockIds.includes(block)?block:blockRows[0]?.id;
  const blockTitle = (id: string) =>
    (detailKey === detailScope ? blockNames.get(id) : undefined) ?? ("Блок " + (blockIds.indexOf(id) + 1));
  function exportCsv(){
    const cell = (value: unknown) => {
      const text = String(value ?? "");
      const safe = /^(?:[\t\r\n]|\s*[=+@-])/.test(text) ? "'" + text : text;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    const data=[["Дата","Сотрудник","Проект","Город","Проверяющий","Балл"],...filtered.map(r=>[r.review_date,r.employee_name,r.project,r.city,r.reviewer_name,r.total_score])];
    const csv = "\uFEFF" + data.map(row => row.map(cell).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a=document.createElement("a");a.href=url;a.download=`${department}-quality.csv`;a.click();URL.revokeObjectURL(url);
  }
  if(loading)return <SkeletonRows rows={8}/>;
  if(failed)return <ErrorState onRetry={()=>setRefresh(v=>v+1)}/>;
  return <div className={styles.coordinatorDashboard}>
    <div className={styles.coordinatorHeader}><h2>{manager?"Аналитика менеджеров":"Аналитика отдела реализации"}</h2><button type="button" className={styles.chartBack} onClick={exportCsv}>Скачать CSV</button></div>
    <p className={styles.fieldNote}>Завершённые проверки. Нулевые оценки учитываются, отсутствующие исключаются из среднего. Исторические даты могут быть приблизительными. Разные шаблоны ограничивают сопоставимость проектов.</p>
    <div className={styles.coordinatorFilters}>
      <label>Сортировка <select value={sort} onChange={e=>setSort(e.target.value)}><option value="average">Средний балл ↓</option><option value="lowest">Средний балл ↑</option><option value="count">Количество ↓</option><option value="zero">Нулевые ↓</option><option value="name">По названию А–Я</option></select></label>
    </div>
    <div className={styles.coordinatorTabs}>{([["overview","Обзор"],["employees","Сотрудники"],["projects","Проекты"],["compare","Сравнение"],["criteria","Критерии"]] as const).map(([id,label])=><button type="button" className={styles.chartBack} aria-pressed={tab===id} key={id} onClick={()=>setTab(id)}>{label}</button>)}</div>
    {!filtered.length?<EmptyState title="Нет проверок" text="Измените фильтры."/>:<>
    <div className={styles.coordinatorKpis}>{[["Проверок",total.count],["Среднее качество",pct(total.average)],["Медиана",pct(total.median)],[manager?"Менеджеров":"Координаторов",total.people],["Проектов",projects.length],["Нулевых",total.zero],["Ниже 60%",total.low],["Без оценки",total.count-total.scored]].map(([label,value])=><div key={label} className={styles.coordinatorKpi}><div className={styles.fieldNote}>{label}</div><strong>{value}</strong></div>)}</div>
    {tab==="overview"&&<><TrendLine series={[series("Отдел",filtered)]} caption="Динамика отдела по месяцам"/><BlockBars bars={bars(projects)} caption="Сравнение проектов" order="keep" showBaseline/><BlockBars bars={bars(employees.filter(r=>r.scored>=3))} caption={manager?"Менеджеры с тремя и более оценками":"Координаторы с тремя и более оценками"} order="keep" showBaseline/><p className={styles.fieldNote}>Проверок с оценками по блокам: {filtered.filter(r=>Object.values(r.group_scores??{}).some(v=>v!==null)).length} из {total.count}. Исторические записи без детализации не используются для оценки блоков.</p><h3>Зоны внимания</h3>{table(employees.filter(r=>r.low>0).sort((a,b)=>(a.average??101)-(b.average??101)))}</>}
    {tab==="employees"&&<><h3>{manager?"Карточки менеджеров":"Карточки координаторов"}</h3><div className={styles.coordinatorPicker}>{employees.map(e=><button type="button" className={styles.coordinatorAction} aria-pressed={openPerson===e.key} key={e.key} onClick={()=>setOpenPerson(openPerson===e.key?"":e.key)}>{e.name} · {pct(e.average)} · {e.count} пров.</button>)}</div>{employees.filter(e=>e.key===openPerson).map(e=><section key={e.key} className={styles.chart}><h3>{e.name}</h3><p className={styles.fieldNote}>Проверок: {e.count} · Среднее: {pct(e.average)} · Нулевых: {e.zero}</p><TrendLine series={[series(e.name,e.items,e.key)]} caption="Индивидуальная динамика"/><div className={styles.coordinatorTable}><table className={primitives.table}><thead><tr><th>Дата</th><th>Проект</th><th>Оценка</th></tr></thead><tbody>{e.items.map(r=><tr key={r.id}><td>{r.review_date}</td><td>{r.project}</td><td>{fmt(r.total_score)}</td></tr>)}</tbody></table></div></section>)}{table(employees)}<h3>Помесячная матрица сотрудников</h3><div className={styles.coordinatorTable}><table className={primitives.table}><thead><tr><th>Сотрудник</th>{months.map(m=><th key={m}>{monthLabel(m)}</th>)}</tr></thead><tbody>{employees.map(e=><tr key={e.key}><td>{e.name}</td>{months.map(m=>{const v=coordinatorStats(e.items.filter(r=>r.review_date.startsWith(m))).average;return <td key={m}><Badge color={scoreTone(v)}>{fmt(v)}</Badge></td>;})}</tr>)}</tbody></table></div></>}
    {tab==="projects"&&<>{table(projects)}<TrendLine series={projects.map(p=>series(p.name,p.items))} caption="Динамика проектов"/><h3>Проверяющие</h3>{table(group(r=>r.reviewer_name))}</>}
    {tab==="criteria"&&<><h3>Качество по блокам чек-листов</h3><p className={styles.fieldNote}>Только сохранённые оценки блоков. Название берётся из последней проверки с сохранённым названием или из шаблона. Порог внимания — ниже 60%. Исторические проверки без оценок блоков исключены.</p>{!blockRows.length?<EmptyState title="Нет детальных оценок" text="Оценки появятся после заполнения проверок по чек-листам."/>:<><div className={styles.coordinatorTable}><table className={primitives.table}><thead><tr><th>Блок</th><th>Оценок</th><th>Средний %</th><th>Нулевых</th><th>Ниже 60%</th></tr></thead><tbody>{blockRows.map(b=><tr key={b.id}><td><button className={styles.coordinatorAction} type="button" onClick={()=>setBlock(b.id)}>{blockTitle(b.id)}</button></td><td>{b.count}</td><td><Badge color={scoreTone(b.average)}>{fmt(b.average)}</Badge></td><td>{b.zero}</td><td>{b.low}</td></tr>)}</tbody></table></div>{activeBlock&&<><h3>{blockTitle(activeBlock)}</h3><div className={styles.coordinatorTable}><table className={primitives.table}><thead><tr><th>Сотрудник / проект</th><th>Оценок</th><th>Средний %</th><th>Ниже 60%</th></tr></thead><tbody>{[...employees,...projects].map((e,i)=>({name:e.name,key:i,...blockStats(activeBlock,e.items)})).filter(e=>e.count>0).map(e=><tr key={e.key}><td>{e.name}</td><td>{e.count}</td><td>{fmt(e.average)}</td><td>{e.low}</td></tr>)}</tbody></table></div><TrendLine series={[{kind:activeBlock,label:blockTitle(activeBlock),points:months.map(month=>{const stat=blockStats(activeBlock,filtered.filter(r=>r.review_date.startsWith(month)));return {month,label:monthLabel(month),value:stat.average,reviews:stat.count};})}]} caption="Динамика блока"/></>}</>}</>}
    {tab==="criteria"&&<>
      <h3>Отдельные вопросы чек-листов</h3>
      <p className={styles.fieldNote}>
        Распределение фактических ответов 0/1/2. Переключатели Да/Нет могут использовать ту же шкалу.
        Неприменимые и пустые ответы исключены.
      </p>
      <button className={styles.coordinatorAction} type="button" disabled={detailBusy}
        onClick={()=>setRefresh(v=>v+1)}>{detailBusy?"Загрузка…":"Обновить ответы"}</button>
      {detailError&&<p role="alert">Не удалось загрузить ответы. Повторите попытку.</p>}
      {detailKey===detailScope&&<>
        <p className={styles.fieldNote}>Проверок с ответами: {answeredReviews.size} из {total.count}.</p>
        {questions.size===0
          ? <EmptyState title="Нет ответов по вопросам" text="Для этих проверок нет сохранённых ответов."/>
          : <div className={styles.coordinatorTable}>
            <table className={primitives.table}>
              <thead><tr><th>Блок</th><th>Вопрос</th><th>Ответов</th><th>0</th><th>1</th><th>2</th></tr></thead>
              <tbody>{[...questions].map(([key,q])=><tr key={key}>
                <td>{q.group}</td><td>{q.title}</td><td>{q.count}</td>
                <td>{q.zero}</td><td>{q.one}</td><td>{q.two}</td>
              </tr>)}</tbody>
            </table>
          </div>}
      </>}
    </>}
    {tab==="compare"&&<>
      <p>Выберите до пяти сотрудников для сравнения.</p>
      <input className={styles.coordinatorSearch} placeholder="Найти сотрудника для сравнения"
        value={compareSearch} onChange={event=>setCompareSearch(event.target.value)} />
      <div className={styles.coordinatorPicker}>
        {employees.filter(employee=>selectedKeys.includes(employee.key) ||
          employee.name.toLowerCase().includes(compareSearch.trim().toLowerCase())).map(employee=>{
          const checked = selectedKeys.includes(employee.key);
          return <label key={employee.key}>
            <input type="checkbox" checked={checked} disabled={selectedKeys.length>=5&&!checked}
              onChange={()=>setSelected(checked
                ? selectedKeys.filter(key=>key!==employee.key)
                : [...selectedKeys,employee.key])} />
            {employee.name}
          </label>;
        })}
      </div>
      {table(selectedEmployees)}
      <TrendLine series={selectedEmployees.map(employee=>series(employee.name,employee.items,employee.key))}
        caption="Сравнение динамики" />
      <div className={styles.coordinatorTable}>
        <table className={primitives.table}>
          <thead><tr><th>Дата</th><th>Сотрудник</th><th>Проект</th><th>Балл</th><th>Проверяющий</th></tr></thead>
          <tbody>{filtered.filter(row=>selectedKeys.includes(reviewEmployeeKey(row))).map(row=><tr key={row.id}>
            <td>{row.review_date}</td><td>{row.employee_name}</td><td>{row.project}</td>
            <td>{fmt(row.total_score)}</td><td>{row.reviewer_name}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
    </>}
  </div>;
}
