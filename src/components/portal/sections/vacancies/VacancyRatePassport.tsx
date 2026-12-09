"use client";

import { useEffect, useMemo, useState } from "react";
import { usePortal } from "@/components/portal/context/PortalContext";
import { Button } from "@/components/portal/ui/Button";
import { incomePerShift, incomePerWeek, incomePerMonth, joinRatesWithCards } from "../rates/rateMetrics";
import { projectRateKey } from "./vacancyRateKey";
import styles from "./VacancyDetail.module.css";

const rub = (value: number | null) => value === null ? "—" : value.toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " ₽";

export function VacancyRatePassport({ projectTitle, rateId, onRateChange }: { projectTitle: string; rateId: string; onRateChange: (id:string)=>void }) {
  const { rates, rateCards, ratesLoading, ratesError, refreshRates, ensureRates, can, pushToast } = usePortal();
  const [city, setCity] = useState("");
  const allowed = can("rates");
  useEffect(() => { if (allowed && !projectTitle.toLowerCase().includes("патент")) ensureRates(); }, [allowed, projectTitle, ensureRates]);
  const rows = useMemo(() => {
    if (!allowed) return [];
    const key = projectRateKey(projectTitle);
    return joinRatesWithCards(rates, rateCards.filter((card) => projectRateKey(card.project) === key))
      .sort((a,b) => a.card.city.localeCompare(b.card.city, "ru") || a.rate.position.localeCompare(b.rate.position, "ru") || a.card.legal_entity.localeCompare(b.card.legal_entity, "ru"));
  }, [allowed, projectTitle, rates, rateCards]);
  const cities = [...new Set(rows.map(({ card }) => card.city))];
  const selectedCity = rows.find(({rate})=>rate.id===rateId)?.card.city;
  const currentCity = selectedCity ?? (cities.includes(city) ? city : "");
  const options = rows.filter(({ card }) => card.city === currentCity);
  const selected = options.find(({ rate }) => rate.id === rateId);
  if (!allowed || projectTitle.toLowerCase().includes("патент")) return null;
  if (ratesLoading) return <div className={styles.passport}>Загрузка ставок…</div>;
  if (ratesError) return <div className={styles.passport}><span>Не удалось загрузить ставки.</span><Button size="sm" onClick={refreshRates}>Повторить</Button></div>;
  if (!rows.length) return <div className={styles.passport}><strong>Доход по проекту</strong><span className={styles.passportMeta}>В разделе «Ставки» пока нет тарифов для этой вакансии.</span></div>;
  if (!selected) return <div className={styles.passport}><strong>Выберите тариф для вакансии и скрипта</strong><div className={styles.passportFilters}><label>Город<select value={currentCity} onChange={e=>{setCity(e.target.value);onRateChange("");}}><option value="">Выберите город</option>{cities.map(c=><option key={c} value={c}>{c}</option>)}</select></label><label>Должность / юрлицо<select value="" disabled={!currentCity} onChange={e=>onRateChange(e.target.value)}><option value="">Выберите тариф</option>{options.map(({rate:r,card:c})=><option key={r.id} value={r.id}>{r.position}{c.legal_entity?" · "+c.legal_entity:""}</option>)}</select></label></div><p className={styles.passportMeta}>После выбора условия будут доступны для скрипта разговора.</p></div>;
  const { rate, card } = selected;
  const metrics = [["За час", rub(rate.rate_hour)], ["За смену", rub(incomePerShift(rate))], ["За неделю", rub(incomePerWeek(rate))], ["За месяц", rub(incomePerMonth(rate))]];
  const schedule = rate.schedule === "flexible" ? "Гибкий" : rate.schedule === "parttime" ? "Частичная занятость" : rate.schedule;
  const meta = [card.legal_entity || null, schedule ? "График " + schedule : null, rate.shift_hours + " ч/смена", rate.shifts_per_month ? rate.shifts_per_month + " смен/месяц" : null].filter(Boolean).join(" · ");
  async function copy() {
    const message = [projectTitle + " — " + rate.position, "Город: " + card.city, meta, ...metrics.filter(([,v]) => v !== "—").map(([k,v]) => k + ": " + v), "Доход расчётный; зависит от фактически отработанных смен и условий тарифа."].join("\n");
    try { await navigator.clipboard.writeText(message); pushToast("Условия скопированы"); }
    catch { pushToast("Не удалось скопировать условия", "error"); }
  }
  return <div className={styles.passport}>
    <div className={styles.passportHead}><span className={styles.passportTitle}>Доход по выбранному тарифу</span><Button size="sm" onClick={copy}>Копировать условия</Button></div>
    <div className={styles.passportFilters}>
      <label>Город<select value={currentCity} onChange={(e) => { setCity(e.target.value); onRateChange(""); }}><option value="">Выберите город</option>{cities.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
      <label>Должность / юрлицо<select value={rate.id} onChange={(e) => onRateChange(e.target.value)}><option value="">Выберите тариф</option>{options.map(({ rate: r, card: c }) => <option key={r.id} value={r.id}>{r.position}{c.legal_entity ? " · " + c.legal_entity : ""}</option>)}</select></label>
    </div>
    <div className={styles.passportMetrics}>{metrics.map(([label,value]) => <div className={styles.passportMetric} key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <p className={styles.passportMeta}>{meta}. Расчётный доход по данным раздела «Ставки», не гарантия выплаты.</p>
  </div>;
}
