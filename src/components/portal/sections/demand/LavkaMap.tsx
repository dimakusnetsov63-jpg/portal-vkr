"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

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

function Archive({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    function receive(event: MessageEvent) {
      const node = frame.current;
      if (
        !node ||
        event.source !== node.contentWindow ||
        event.origin !== "null"
      )
        return;
      const height = event.data?.lavkaHeight;
      if (Number.isFinite(height) && height > 0 && height < 100000)
        node.style.height = height + "px";
      if (event.data?.lavkaTop) node.scrollIntoView({ block: "start" });
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  const source = useMemo(
    () =>
      html.replace(
        "</body>",
        `<script>
const resizeReport = () => parent.postMessage({lavkaHeight: Math.ceil(document.body.getBoundingClientRect().height + 40)}, "*");
new ResizeObserver(resizeReport).observe(document.body);
resizeReport();
document.getElementById("weeklyTable").addEventListener("click", e => {
  if (e.target.closest("button")) parent.postMessage({lavkaTop:true},"*");
});
</script></body>`,
      ),
    [html],
  );
  return (
    <iframe
      ref={frame}
      title="Лавка — потребность по районам и неделям"
      sandbox="allow-scripts allow-downloads"
      referrerPolicy="no-referrer"
      srcDoc={source}
      style={{
        width: "100%",
        height: "85dvh",
        display: "block",
        border: 0,
        scrollMarginTop: 90,
      }}
    />
  );
}

function DataView({ live }: { live: boolean }) {
  const [result, setResult] = useState<
    Awaited<ReturnType<typeof history>> | string
  >();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    (live ? history(signal) : loadArchive(signal))
      .then((data) => {
        if (!signal.aborted) setResult(data);
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [live]);
  if (failed)
    return (
      <p role="alert">
        Не удалось загрузить отчёт. Проверьте подключение и повторите попытку.
      </p>
    );
  if (result === undefined) return <p role="status">Загрузка отчёта…</p>;
  if (typeof result === "string")
    return result ? (
      <Archive html={result} />
    ) : (
      <p>
        Нет доступа к отчёту. Проверьте права на «Потребность» и проект «Яндекс
        Лавка».
      </p>
    );
  return result.weeks.length ? (
    <Report {...result} />
  ) : (
    <p>Нет доступной истории по адресам Лавки.</p>
  );
}

export function LavkaMap() {
  const [live, setLive] = useState(false);
  const [revision, reload] = useState(0);
  return (
    <section
      style={{
        width: "100%",
        minWidth: 0,
        background: "white",
        color: "#192d42",
        padding: "clamp(10px,2vw,24px)",
        borderRadius: 16,
      }}
    >
      <h2 style={{ fontWeight: 700, fontSize: 22, marginBottom: 14 }}>
        Яндекс Лавка · Потребность по адресам
      </h2>
      <div
        style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}
      >
        {[false, true].map((mode) => (
          <button
            type="button"
            key={String(mode)}
            aria-pressed={live === mode}
            style={{
              ...control,
              background: mode === live ? "#075985" : "white",
              color: mode === live ? "white" : "#192d42",
            }}
            onClick={() => setLive(mode)}
          >
            {mode ? "История портала" : "Аналитика по карте · 20.10–07.12.2026"}
          </button>
        ))}
        <button
          type="button"
          style={control}
          onClick={() => reload((v) => v + 1)}
        >
          Обновить
        </button>
      </div>
      <DataView key={String(live) + revision} live={live} />
    </section>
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
