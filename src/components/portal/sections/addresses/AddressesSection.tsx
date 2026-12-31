"use client";

import { useEffect, useMemo, useState } from "react";
import type { Snapshot } from "@/lib/portal/lavkaData";
import { useAddressReads } from "../../context/AddressReads";
import { CityFilter } from "@/components/portal/ui/CityFilter";
import { cityOptionsFrom } from "@/components/portal/ui/cityOptions";
import { usePortal } from "@/components/portal/context/PortalContext";
import { Button } from "@/components/portal/ui/Button";
import { Icon } from "@/components/portal/ui/Icon";
import { PageHead } from "@/components/portal/ui/PageHead";
import { Panel } from "@/components/portal/ui/Panel";
import { EmptyState, ErrorState, SkeletonCards, SkeletonRows } from "@/components/portal/ui/StateViews";
import styles from "./AddressesSection.module.css";
import { activeListOptions } from "@/lib/portal/candidateOptions";
import { visibleProjectOptions } from "@/lib/auth/projectAccess";
import type { AddressObjectType, AddressStatus } from "@/lib/supabase/addresses.types";
import primitives from "@/components/portal/ui/primitives.module.css";
import { AddAddressModal } from "./AddAddressModal";
import { ImportDemandModal } from "./ImportDemandModal";
import { AddressesDashboard } from "./AddressesDashboard";
import { AddressesTable } from "./AddressesTable";
import { OBJECT_TYPE_LABELS, OBJECT_TYPES, PRIORITY_LEVELS, STATUS_LABELS, ADDRESS_STATUSES } from "./addressOptions";
import { splitFilteredAddresses, type AddressFilters } from "./addressFilters";
import { calculateAddressMetrics } from "./addressMetrics";

const EMPTY_FILTERS: Omit<AddressFilters, "showArchived"> = {
  search: "",
  project: "",
  city: "",
  position: "",
  district: "",
  metro: "",
  objectType: "",
  status: "",
  priority: 0,
  coordinator: "",
};

export function AddressesSection() {
  const {
    addresses: allCards,
    addressesLoading,
    addressesError,
    refreshAddresses,
    addAddress,
    openAddressDrawer,
    listOptions,
    setContextAction,
    currentUser,
    canEdit,
  } = usePortal();

  const reads = useAddressReads();
  const [day,setDay]=useState("");
  const [daily,setDaily]=useState<{day:string; rows:Snapshot[]; failed?:boolean}>();
  useEffect(()=>{
    if(!day || addressesLoading || addressesError)return;
    const controller=new AbortController();
    reads.history(controller.signal,day).then(rows=>{
      if(!controller.signal.aborted)setDaily({day,rows});
    }).catch(()=>{if(!controller.signal.aborted)setDaily({day,rows:[],failed:true})});
    return ()=>controller.abort();
  },[day,allCards,addressesLoading,addressesError,reads]);
  const addresses=useMemo(()=>{
    if(!day)return allCards;
    if(daily?.day!==day)return [];
    const byId=new Map(daily.rows.map(r=>[r.id,r]));
    return allCards.filter(a=>byId.has(a.id)).map(a=>{
      const r=byId.get(a.id)!;
      return {...a,required_count:r.count,district:r.district,position:r.job,city:r.city};
    });
  },[allCards,day,daily]);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  // Сегментированный переключатель "Активные / Архив" — один экран, без
  // перехода между страницами (см. requirements/addresses.md).
  const [showArchived, setShowArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  // "Загрузить потребность" — доступно только head/coordinator (см.
  // requirements/addresses.md, раздел «Импорт потребности»), в отличие от
  // остального раздела, доступного всем четырём ролям.
  const [importModalOpen, setImportModalOpen] = useState(false);
  // Обе проверки — дословно то же условие, что стоит в политиках
  // project_import_configs / staffing_demand_imports / address_demand_history
  // после фазы C4: `edit('addresses') and edit('settings')`. Одного
  // edit('addresses') мало — раздел «Адреса» редактируют все четыре роли, а
  // импорт только head и coordinator.
  const canImport = canEdit("addresses") && canEdit("settings");

  useEffect(() => {
    setContextAction({ label: "Добавить адрес", onClick: () => setModalOpen(true) });
    return () => setContextAction(null);
  }, [setContextAction]);

  function setFilter<K extends keyof typeof EMPTY_FILTERS>(key: K, value: (typeof EMPTY_FILTERS)[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  function resetFilters() {
    setFilters(EMPTY_FILTERS);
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
  const cityOptions = useMemo(() => cityOptionsFrom(addresses.filter(a=>!filters.project||a.project===filters.project).map(a=>a.city)), [addresses,filters.project]);
  const positionOptions = useMemo(() => activeListOptions(listOptions, "position").map((o) => o.value), [listOptions]);
  const coordinatorOptions = useMemo(
    () => activeListOptions(listOptions, "coordinator").map((o) => o.value),
    [listOptions],
  );

  // Район/метро не имеют общего справочника (в отличие от города/должности/
  // координатора) — варианты фильтра строятся из уже загруженных данных, без
  // отдельного списка в Настройках.
  const districtOptions = useMemo(
    () => Array.from(new Set(addresses.map((a) => a.district).filter((v): v is string => Boolean(v)))).sort(),
    [addresses],
  );
  const metroOptions = useMemo(
    () => Array.from(new Set(addresses.map((a) => a.metro).filter((v): v is string => Boolean(v)))).sort(),
    [addresses],
  );

  // KPI не зависят от открытой вкладки — обе выборки считаются независимо от
  // неё. Но от самих фильтров (проект, город, должность, …) зависят все три
  // показателя: дашборд описывает выбранный срез, а не базу целиком.
  const { active: inWorkForKpi, archived: outOfWorkForKpi } = useMemo(
    () => splitFilteredAddresses(addresses, filters),
    [addresses, filters],
  );
  const visibleRows = showArchived ? outOfWorkForKpi : inWorkForKpi;

  const stats = useMemo(
    () => calculateAddressMetrics(inWorkForKpi, outOfWorkForKpi),
    [inWorkForKpi, outOfWorkForKpi],
  );

  return (
    <>
      <PageHead eyebrow="Подбор">Единая карточка объекта: потребность, статус набора и характеристики адреса.</PageHead>

      <div style={{display:"flex",alignItems:"center",flexWrap:"wrap",gap:12,marginBottom:14}}>
        <label>Лавка · Потребность на дату <input type="date" value={day} onChange={e=>{setDay(e.target.value);setDaily(undefined);setFilters(EMPTY_FILTERS);setShowArchived(false)}} style={{border:"1px solid #94a3b8",padding:6,borderRadius:8}}/></label>
        {day && <><Button variant="ghost" size="sm" onClick={()=>setDay("")}>Все проекты · текущие данные</Button>
        <span role="status">{daily?.day!==day?"Загрузка…":daily.failed?"Ошибка загрузки":daily.rows.length?"История Лавки. В карточке открываются текущие данные.":"Нет данных за выбранный день"}</span></>}
      </div>
      {addressesLoading ? (
        <SkeletonCards count={3} className={styles.statGrid3} />
      ) : (
        <AddressesDashboard stats={stats} />
      )}

      <Panel>
        <div className={primitives.toolbar}>
          <div className={`${primitives.pillTabs} ${primitives.pillTabsInline}`}>
            <button
              className={`${primitives.pillTabButton} ${!showArchived ? primitives.pillTabButtonActive : ""}`}
              onClick={() => setShowArchived(false)}
              title="Объекты, по которым сейчас идёт набор — «Требуется» больше нуля"
            >
              Активные
            </button>
            <button
              className={`${primitives.pillTabButton} ${showArchived ? primitives.pillTabButtonActive : ""}`}
              onClick={() => setShowArchived(true)}
              title="Убранные в архив вручную и те, у кого «Требуется» равно нулю — объект вернётся в «Активные» сам, как только потребность появится снова"
            >
              Архив
            </button>
          </div>

          <div className={primitives.searchField} style={{ minWidth: 240 }}>
            <Icon name="search" size={16} />
            <input
              type="text"
              data-guide="addresses-search" placeholder="Поиск по адресу, метро, району, координатору"
              value={filters.search}
              onChange={(e) => setFilter("search", e.target.value)}
            />
          </div>

          <select className={primitives.select} value={filters.project} onChange={(e) => setFilter("project", e.target.value)}>
            <option value="">Все проекты</option>
            {projectOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <CityFilter value={filters.city} onChange={(city) => setFilter("city", city)} options={cityOptions} />

          <select
            className={primitives.select}
            value={filters.position}
            onChange={(e) => setFilter("position", e.target.value)}
          >
            <option value="">Все специализации</option>
            {positionOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            className={primitives.select}
            value={filters.district}
            onChange={(e) => setFilter("district", e.target.value)}
          >
            <option value="">Все районы</option>
            {districtOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select className={primitives.select} value={filters.metro} onChange={(e) => setFilter("metro", e.target.value)}>
            <option value="">Все станции метро</option>
            {metroOptions.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            className={primitives.select}
            value={filters.objectType}
            onChange={(e) => setFilter("objectType", e.target.value as AddressObjectType | "")}
          >
            <option value="">Все типы объекта</option>
            {OBJECT_TYPES.map((t) => (
              <option key={t} value={t}>
                {OBJECT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>

          <select
            className={primitives.select}
            value={filters.status}
            onChange={(e) => setFilter("status", e.target.value as AddressStatus | "")}
          >
            <option value="">Все статусы</option>
            {ADDRESS_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>

          <select
            className={primitives.select}
            value={filters.priority || ""}
            onChange={(e) => setFilter("priority", e.target.value ? Number(e.target.value) : 0)}
          >
            <option value="">Все приоритеты</option>
            {PRIORITY_LEVELS.map((p) => (
              <option key={p} value={p}>
                {"★".repeat(p)}
              </option>
            ))}
          </select>

          <select
            className={primitives.select}
            value={filters.coordinator}
            onChange={(e) => setFilter("coordinator", e.target.value)}
          >
            <option value="">Все координаторы</option>
            {coordinatorOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <Button variant="ghost" size="sm" data-guide="addresses-clear" onClick={resetFilters}>
            Сбросить
          </Button>
          <div className={primitives.spacer} />
          {canImport && (
            <Button size="sm" data-guide="addresses-import" onClick={() => setImportModalOpen(true)}>
              <Icon name="download" size={14} />
              Загрузить потребность
            </Button>
          )}
          <Button variant="primary" size="sm" data-guide="addresses-new" onClick={() => setModalOpen(true)}>
            <Icon name="plus" size={14} />
            Добавить адрес
          </Button>
        </div>

        {addressesLoading && <SkeletonRows rows={9} />}
        {!addressesLoading && addressesError && <ErrorState onRetry={refreshAddresses} />}
        {!addressesLoading &&
          !addressesError &&
          (visibleRows.length === 0 ? (
            <EmptyState
              title={showArchived ? "В архиве пусто" : "Адреса не найдены"}
              text="Измените условия поиска, сбросьте фильтры или добавьте первый адрес."
              onReset={resetFilters}
            />
          ) : (
            <AddressesTable rows={visibleRows} resetKey={JSON.stringify({filters,showArchived})} onRowClick={openAddressDrawer} />
          ))}
      </Panel>

      {modalOpen && <AddAddressModal onClose={() => setModalOpen(false)} onSubmit={addAddress} />}
      {importModalOpen && canImport && <ImportDemandModal onClose={() => setImportModalOpen(false)} />}
    </>
  );
}
