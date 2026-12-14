import { useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/portal/ui/Button";

type Point = { x: number; y: number };
type Place = {
  id: string;
  label: string;
  point: Point | null;
  weeks: Map<string, number>;
  latest: number;
};

function project(lat: number | null, lon: number | null) {
  if (
    lat == null ||
    lon == null ||
    Math.abs(lat) > 85.05 ||
    Math.abs(lon) > 180 ||
    (!lat && !lon)
  )
    return null;
  return {
    x: (lon + 180) / 360,
    y: (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2,
  };
}

function monday(date: string) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

async function history(signal: AbortSignal) {
  const db = createClient();
  const places = new Map<string, Place>();
  const weeks = new Set<string>();
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db
      .from("address_demand_history")
      .select(
        "address_id,city,demand_date,required_count,addresses(full_address,latitude,longitude)",
      )
      .in("project", ["Яндекс Лавка", "Лавка"])
      .order("demand_date")
      .order("address_id")
      .range(offset, offset + 499)
      .abortSignal(signal);
    if (error) throw error;
    for (const row of data) {
      const a = row.addresses;
      if (!a) continue;
      const key = row.address_id;
      let place = places.get(key);
      if (!place) {
        place = {
          id: key,
          label: row.city + ", " + a.full_address,
          point: project(a.latitude, a.longitude),
          weeks: new Map(),
          latest: 0,
        };
        places.set(key, place);
      }
      const week = monday(row.demand_date);
      weeks.add(week);
      place.weeks.set(week, row.required_count);
      place.latest = row.required_count;
    }
    if (data.length < 500) break;
  }
  return { places: [...places.values()], weeks: [...weeks].reverse() };
}

const dateLabel = (iso: string) => iso.split("-").reverse().join(".");
const control = {
  padding: "6px 12px",
  borderRadius: 8,
  border: "1px solid #94a3b8",
  cursor: "pointer",
};

async function loadArchive(signal: AbortSignal) {
  const { data, error } = await createClient()
    .from("demand_map_reports")
    .select("gzip_base64")
    .eq("report_id", "lavka-20261207")
    .abortSignal(signal)
    .maybeSingle();
  if (error) throw error;
  if (!data) return "";
  const bytes = Uint8Array.from(atob(data.gzip_base64), (c) => c.charCodeAt(0));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join(
    "",
  );
  if (
    hex !== "aabaecc6ff27c3206875dff167065130230d543da778440879c82727f7c36319"
  )
    throw new Error("Неверная контрольная сумма отчёта");
  return new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).text();
}

export function LavkaMap() {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof history>>>();
  const [failed, setFailed] = useState(false);
  const [archive, setArchive] = useState<string>();
  const [live, setLive] = useState(false);
  function open(showLive = false) {
    request.current?.abort();
    setLive(showLive);
    setArchive(undefined);
    dialog.current?.showModal();
    const controller = new AbortController();
    request.current = controller;
    setFailed(false);
    setResult(undefined);
    (showLive ? history(controller.signal) : loadArchive(controller.signal))
      .then((data) => {
        if (controller.signal.aborted) return;
        if (typeof data === "string") setArchive(data);
        else setResult(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
  }
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => open()}>
        Аналитика по карте
      </Button>
      <dialog
        ref={dialog}
        aria-label="Аналитика по карте"
        onClose={() => request.current?.abort()}
        style={{
          margin: "auto",
          width: 1120,
          maxWidth: "96vw",
          maxHeight: "94dvh",
          borderRadius: 18,
          padding: 20,
          background: "white",
          color: "#192d42",
          fontSize: 14,
          textAlign: "left",
          whiteSpace: "normal",
        }}
      >
        <header
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 14,
          }}
        >
          <strong style={{ fontSize: 20 }}>
            Лавка · Потребность по адресам
          </strong>
          <button
            type="button"
            style={control}
            onClick={() => dialog.current?.close()}
          >
            Закрыть
          </button>
        </header>
        <div
          style={{
            display: "flex",
            gap: 8,
            flexWrap: "wrap",
            marginBottom: 10,
          }}
        >
          <button
            type="button"
            aria-pressed={!live}
            style={{ ...control, background: !live ? "#dbeafe" : "white" }}
            onClick={() => open()}
          >
            Карта районов · 20.10–07.12.2026
          </button>
          <button
            type="button"
            aria-pressed={live}
            style={{ ...control, background: live ? "#dbeafe" : "white" }}
            onClick={() => open(true)}
          >
            История портала
          </button>
        </div>
        {failed ? (
          <button type="button" style={control} onClick={() => open(live)}>
            Не удалось загрузить историю. Повторить
          </button>
        ) : !live ? (
          archive === undefined ? (
            "Загрузка карты…"
          ) : !archive ? (
            "Отчёт недоступен."
          ) : (
            <iframe
              title="Лавка — потребность по районам и неделям"
              sandbox="allow-scripts allow-downloads"
              referrerPolicy="no-referrer"
              srcDoc={archive}
              style={{ width: "100%", height: "72dvh", border: 0 }}
            />
          )
        ) : !result ? (
          "Загрузка истории…"
        ) : !result.weeks.length ? (
          "Нет доступной истории по адресам Лавки."
        ) : (
          <Report {...result} />
        )}
      </dialog>
    </>
  );
}

function Report({ places, weeks }: { places: Place[]; weeks: string[] }) {
  const [week, setWeek] = useState("");
  const [query, setQuery] = useState("");
  const [selected, select] = useState<Place>();
  const [zoom, setZoom] = useState(11);
  const rows = useMemo(
    () =>
      places
        .filter(
          (p) =>
            (!week || p.weeks.has(week)) &&
            p.label.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .sort(
          (a, b) =>
            (b.weeks.get(week) ?? b.latest) - (a.weeks.get(week) ?? a.latest),
        ),
    [places, week, query],
  );
  const mapped = rows.filter((p) => p.point);
  const active = selected ?? mapped[0];
  const center = active?.point ?? mapped[0]?.point;
  const scale = 256 * 2 ** zoom;
  const value = (p: Place) => p.weeks.get(week) ?? p.latest;
  const columns = week ? [week] : weeks;
  const tiles = [];
  if (center) {
    const left = center.x * scale,
      top = center.y * scale;
    for (let x = Math.floor((left - 540) / 256); x <= (left + 540) / 256; x++)
      for (let y = Math.floor((top - 165) / 256); y <= (top + 165) / 256; y++) {
        if (x < 0 || y < 0 || Math.max(x, y) >= 2 ** zoom) continue;
        tiles.push(
          <div
            key={x + "-" + y}
            style={{
              position: "absolute",
              width: 256,
              height: 256,
              left: "calc(50% + " + (x * 256 - left) + "px)",
              top: 165 + y * 256 - top,
              backgroundImage:
                "url(https://tile.openstreetmap.org/" +
                zoom +
                "/" +
                x +
                "/" +
                y +
                ".png)",
            }}
          />,
        );
      }
  }
  return (
    <>
      <div
        style={{
          display: "flex",
          gap: 10,
          flexWrap: "wrap",
          alignItems: "center",
          marginBottom: 12,
        }}
      >
        <select
          aria-label="Неделя"
          style={control}
          value={week}
          onChange={(e) => {
            setWeek(e.target.value);
            select(undefined);
          }}
        >
          <option value="">Все недели ({weeks.length})</option>
          {weeks.map((w) => (
            <option key={w} value={w}>
              С {dateLabel(w)}
            </option>
          ))}
        </select>
        <input
          style={{ ...control, cursor: "text" }}
          type="search"
          placeholder="Город или адрес"
          aria-label="Город или адрес"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            select(undefined);
          }}
        />
        <b>
          Адресов {rows.length} · Без координат {rows.length - mapped.length}
        </b>
      </div>
      {center && (
        <div
          style={{
            position: "relative",
            height: 330,
            overflow: "hidden",
            borderRadius: 12,
            background: "#e1ebef",
          }}
        >
          {tiles}
          {mapped.map(
            (p) =>
              p.point && (
                <button
                  type="button"
                  key={p.id}
                  title={p.label}
                  aria-label={p.label + " — " + value(p)}
                  onClick={() => select(p)}
                  style={{
                    position: "absolute",
                    left:
                      "calc(50% + " + (p.point.x - center.x) * scale + "px)",
                    top: 165 + (p.point.y - center.y) * scale,
                    transform: "translate(-50%,-50%)",
                    border: "2px solid white",
                    borderRadius: 24,
                    minWidth: 32,
                    padding: 4,
                    color: "white",
                    cursor: "pointer",
                    fontWeight: 700,
                    zIndex: p === active ? 2 : 1,
                    background: p === active ? "#c2410c" : "#075985",
                  }}
                >
                  {value(p)}
                </button>
              ),
          )}
          <div
            style={{
              position: "absolute",
              top: 10,
              left: 10,
              zIndex: 3,
              background: "white",
              borderRadius: 8,
            }}
          >
            {[1, -1].map((n) => (
              <button
                type="button"
                key={n}
                style={control}
                aria-label={n > 0 ? "Приблизить" : "Отдалить"}
                onClick={() => setZoom(Math.min(18, Math.max(3, zoom + n)))}
              >
                {n > 0 ? "+" : "−"}
              </button>
            ))}
          </div>
          <a
            style={{
              position: "absolute",
              bottom: 0,
              right: 0,
              zIndex: 3,
              background: "white",
              fontSize: 12,
            }}
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            © OpenStreetMap contributors
          </a>
        </div>
      )}
      <div style={{ margin: "12px 0" }} aria-live="polite">
        {active ? (
          <b>
            {active.label} · {value(active)} чел.
            {!active.point && " · Нет координат"}
          </b>
        ) : rows.length ? (
          "Нет координат для карты"
        ) : (
          "Адреса не найдены"
        )}
        <p>
          Неделя начинается в понедельник. В таблице — последнее значение за
          неделю, прочерк означает отсутствие данных.
          {!week && " На карте — последнее известное значение каждого адреса."}
        </p>
      </div>
      <div style={{ overflow: "auto", maxHeight: "35dvh" }}>
        <table
          style={{ width: "100%", whiteSpace: "nowrap", textAlign: "right" }}
        >
          <thead
            style={{
              position: "sticky",
              top: 0,
              background: "#eef3f8",
              zIndex: 1,
            }}
          >
            <tr>
              <th
                style={{
                  position: "sticky",
                  left: 0,
                  background: "inherit",
                  textAlign: "left",
                  padding: 10,
                }}
              >
                Адрес
              </th>
              {columns.map((w) => (
                <th key={w} style={{ padding: 10 }}>
                  с {dateLabel(w)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr
                key={p.id}
                style={{
                  background: p === active ? "#ffedd5" : "white",
                  borderBottom: "1px solid #e2e8f0",
                }}
              >
                <td
                  style={{
                    position: "sticky",
                    left: 0,
                    background: "inherit",
                    textAlign: "left",
                    padding: 9,
                  }}
                >
                  <button
                    type="button"
                    style={{
                      cursor: "pointer",
                      maxWidth: "min(360px,45vw)",
                      whiteSpace: "normal",
                      textAlign: "left",
                      color: "#075985",
                    }}
                    onClick={() => select(p)}
                  >
                    {p.label}
                    {!p.point && " · Нет координат"}
                  </button>
                </td>
                {columns.map((w) => (
                  <td key={w} style={{ padding: 10 }}>
                    {p.weeks.get(w) ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
