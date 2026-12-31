"use client";

import { LavkaMap } from "./demand/LavkaMap";
import { useState } from "react";
import dynamic from "next/dynamic";
import css from "./demand/Forecast.module.css";
const Forecast = dynamic(() => import("./demand/Forecast"), { ssr: false });

export function AnalyticsSection() {
  const [planning, setPlanning] = useState(false);
  return <div className={css.wrap}>
    <nav className={css.tools} aria-label="Аналитика Лавки">
      <button data-guide="analytics-map" aria-pressed={!planning} onClick={() => setPlanning(false)}>Аналитика Лавки</button>
      <button data-guide="analytics-forecast" aria-pressed={planning} onClick={() => setPlanning(true)}>Прогнозирование потребности</button>
    </nav>
    {planning ? <Forecast /> : <LavkaMap />}
  </div>;
}
