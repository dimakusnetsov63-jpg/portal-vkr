"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useAddressReads } from "../../context/AddressReads";
import { ErrorState } from "../../ui/StateViews";
import type { AddressRow } from "@/lib/supabase/addresses.types";
import type { DemandFilters } from "./demandFilters";
import { Button } from "../../ui/Button";
import { addIsoDays, toIsoDate, type DemandWindow } from "@/lib/portal/demandWindow";
import { createClient } from "@/lib/supabase/client";
import { readById } from "@/lib/supabase/readById";
import { datedAddresses, demandMapPoints } from "./demandMapPoints";
import styles from "./DemandSection.module.css";

const pin = L.divIcon({
  className: styles.addressMapPin,
  iconSize: [24, 24],
  iconAnchor: [12, 12],
  popupAnchor: [0, -12],
});

function MapCanvas({ points }: { points: ReturnType<typeof demandMapPoints>["points"] }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const instance = L.map(node, { scrollWheelZoom: false });
    map.current = instance;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).on("tileerror", () => setTileError(true)).addTo(instance);
    const resize = new ResizeObserver(() => instance.invalidateSize({ pan: false }));
    resize.observe(node);
    return () => {
      resize.disconnect();
      instance.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const markers = L.featureGroup(points.map(({ latitude, longitude, addresses }) => {
      const title = addresses.length === 1 ? addresses[0].full_address : `Адресов в точке: ${addresses.length}`;
      const popup = document.createElement("ul");
      for (const address of addresses) {
        const item = document.createElement("li");
        const name = document.createElement("strong");
        name.textContent = address.full_address;
        const detail = document.createElement("div");
        detail.textContent = [
          address.project, address.city, address.position, `Потребность — ${address.required_count}`,
        ].filter(Boolean).join(" · ");
        item.append(name, detail);
        popup.append(item);
      }
      return L.marker([latitude, longitude], { icon: pin, title })
        .on("add", (event) => {
          const marker = event.target as L.Marker;
          marker.getElement()?.setAttribute("aria-label", title);
        })
        .bindPopup(popup, { maxHeight: 240 });
    })).addTo(instance);
    instance.fitBounds(markers.getBounds(), { padding: [32, 32], maxZoom: 15, animate: false });
    return () => { markers.remove(); };
  }, [points]);

  return (
    <>
      {tileError && <p role="status">Подложка карты загрузилась не полностью. Метки адресов доступны.</p>}
      <div ref={container} className={styles.addressMapCanvas} role="region" aria-label="Карта потребности по адресам" />
    </>
  );
}

async function loadDay(day: string, signal: AbortSignal) {
  const db = createClient();
  return readById(async (after, limit) => {
    let query = db.from("address_demand_history")
      .select("id,address_id,required_count,project,city,position")
      .eq("demand_date", day);
    if (after) query = query.gt("id", after);
    const { data, error } = await query.order("id").limit(limit).abortSignal(signal);
    if (error) throw error;
    return data;
  }, signal);
}

export function DemandAddressMap({ period, ...filters }: DemandFilters & { period: DemandWindow }) {
  const today = toIsoDate(new Date());
  const [day, setDay] = useState(today >= period.from && today <= period.to ? today : period.from);
  const [latest, setLatest] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void createClient().from("address_demand_history").select("demand_date")
      .order("demand_date", { ascending: false }).limit(1).abortSignal(controller.signal)
      .then(({ data }) => {
        if (!controller.signal.aborted && data?.length) setLatest(data[0].demand_date);
      });
    return () => controller.abort();
  }, []);

  return (
    <div className={styles.addressMap}>
      <h2>Потребность по адресам</h2>
      <div className={styles.mapDates}>
        <Button type="button" size="sm" aria-label="Предыдущий день" onClick={() => setDay(addIsoDays(day || today, -1))}>←</Button>
        <label>Дата карты <input type="date" value={day} onChange={e => setDay(e.target.value)} /></label>
        <Button type="button" size="sm" aria-label="Следующий день" onClick={() => setDay(addIsoDays(day || today, 1))}>→</Button>
        {latest && <Button type="button" size="sm" onClick={() => setDay(latest)}>
          Последняя выгрузка · {latest.split("-").reverse().join(".")}
        </Button>}
        <Button type="button" size="sm" aria-pressed={!day} onClick={() => setDay("")}>Текущие значения</Button>
      </div>
      <p>{day ? "По выгрузке за выбранный день. Ручные итоги матрицы без адресов не отображаются." : "Текущие значения из карточек адресов."}</p>
      <DayMap key={day} day={day} {...filters} />
    </div>
  );
}

function DayMap({ day, search, project, city, position }: DemandFilters & { day: string }) {
  const reads = useAddressReads();
  const [result, setResult] = useState<AddressRow[] | "error" | null>(null);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    Promise.all([
      reads.registry(request.signal),
      day ? loadDay(day, request.signal) : null,
    ]).then(
      ([rows, history]) => {
        if (!request.signal.aborted) setResult(history ? datedAddresses(rows, history) : rows);
      },
      () => { if (!request.signal.aborted) setResult("error"); },
    );
    return () => request.abort();
  }, [attempt, reads, day]);

  const { points, missing } = useMemo(
    () => demandMapPoints(Array.isArray(result) ? result : [], { search, project, city, position }),
    [result, search, project, city, position],
  );

  return (
    <div className={styles.addressMap}>
      {Array.isArray(result) && <p role="status">Точек на карте: {points.length}</p>}
      {result === null && <p role="status">Загрузка адресов…</p>}
      {result === "error" && <ErrorState onRetry={() => { setResult(null); retry(attempt + 1); }} />}
      {Array.isArray(result) && (
        <>
          {points.length > 0 && <MapCanvas points={points} />}
          {missing > 0 && (
            <p role="status">Адресов без координат: {missing}. Заполните широту и долготу в карточке адреса.</p>
          )}
          {points.length === 0 && missing === 0 && <p role="status">{day && !result.length
            ? "За этот день нет доступных данных по адресам."
            : "Нет адресов с потребностью по этим фильтрам."}</p>}
        </>
      )}
    </div>
  );
}
