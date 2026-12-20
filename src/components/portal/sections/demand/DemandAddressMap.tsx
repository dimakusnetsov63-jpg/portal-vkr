"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useAddressReads } from "../../context/AddressReads";
import { EmptyState, ErrorState } from "../../ui/StateViews";
import type { AddressRow } from "@/lib/supabase/addresses.types";
import type { DemandFilters } from "./demandFilters";
import { demandMapPoints } from "./demandMapPoints";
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
      <div ref={container} className={styles.addressMapCanvas} role="region" aria-label="Карта текущей потребности по адресам" />
    </>
  );
}

export function DemandAddressMap({ search, project, city, position }: DemandFilters) {
  const reads = useAddressReads();
  const [result, setResult] = useState<AddressRow[] | "error" | null>(null);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    reads.registry(request.signal).then(
      (rows) => { if (!request.signal.aborted) setResult(rows); },
      () => { if (!request.signal.aborted) setResult("error"); },
    );
    return () => request.abort();
  }, [attempt, reads]);

  const { points, missing } = useMemo(
    () => demandMapPoints(Array.isArray(result) ? result : [], { search, project, city, position }),
    [result, search, project, city, position],
  );

  return (
    <div className={styles.addressMap}>
      <h2>Текущая потребность по адресам</h2>
      <p>Карта использует координаты из карточек адресов. Даты и статусы строк относятся к матрице.</p>
      {result === null && <p role="status">Загрузка адресов…</p>}
      {result === "error" && <ErrorState onRetry={() => { setResult(null); retry(attempt + 1); }} />}
      {Array.isArray(result) && (
        <>
          {points.length > 0
            ? <MapCanvas points={points} />
            : <EmptyState
                title={missing ? "Нет адресов с координатами" : "Нет адресов с потребностью"}
                text={missing ? "Заполните координаты, чтобы адрес появился на карте." : "Попробуйте изменить фильтры."}
              />}
          {missing > 0 && <p>Без корректных координат: {missing}. Заполните широту и долготу в карточке адреса.</p>}
        </>
      )}
    </div>
  );
}
