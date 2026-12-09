"use client";
import {useEffect,useMemo,useState} from "react";
import {usePortal} from "@/components/portal/context/PortalContext";
import {Button} from "@/components/portal/ui/Button";
import {joinRatesWithCards} from "../rates/rateMetrics";
import {calculateCourier,courierRates,extraValue} from "./samokatCalculatorModel";
import styles from "./SamokatCalculator.module.css";

const rub=(n:number|null)=>n===null?"—":n.toLocaleString("ru-RU",{maximumFractionDigits:0})+" ₽";
const amount=(n:number|null)=>n===null?"—":n.toLocaleString("ru-RU",{maximumFractionDigits:2});
const range=(n:number)=>Array.from({length:n},(_,i)=>i+1);
export function SamokatCalculator({onCopy}:{onCopy:(text:string)=>Promise<void>}){
 const {rates,rateCards,ratesLoading,ratesError,refreshRates,ensureRates,can}=usePortal();
 const allowed=can("rates");
 useEffect(()=>{if(allowed)ensureRates();},[allowed,ensureRates]);
 const rows=useMemo(()=>allowed?courierRates(joinRatesWithCards(rates,rateCards)):[],[allowed,rates,rateCards]);
 const [city,setCity]=useState("");
 const [entity,setEntity]=useState("");
 const [rateId,setRateId]=useState("");
 const [hours,setHours]=useState(12);
 const [days,setDays]=useState(4);
 const [showStandard,setShowStandard]=useState(true);
 const cities=useMemo(()=>[...new Set(rows.map(r=>r.card.city))],[rows]);
 const currentCity=cities.includes(city)?city:cities.includes("Москва")?"Москва":cities[0]??"";
 const cityRows=rows.filter(r=>r.card.city===currentCity);
 const entities=[...new Set(cityRows.map(r=>r.card.legal_entity))];
 const currentEntity=entities.includes(entity)?entity:"";
 const options=cityRows.filter(r=>!currentEntity||r.card.legal_entity===currentEntity);
 const selected=options.find(r=>r.rate.id===rateId)??options.find(r=>r.rate.position==="вело-курьер")??options[0];
 if(!allowed)return <p className={styles.notice}>Для расчёта необходимо право просмотра раздела «Ставки». Обратитесь к администратору.</p>;
 if(ratesLoading)return <p className={styles.notice}>Загружаем действующие ставки портала…</p>;
 if(ratesError)return <div className={styles.notice}>Не удалось загрузить ставки. <Button size="sm" onClick={()=>void refreshRates()}>Повторить</Button></div>;
 if(!selected)return <div className={styles.notice}>В разделе «Ставки» нет доступных тарифов для курьеров проекта Самокат. <Button size="sm" onClick={()=>void refreshRates()}>Обновить</Button></div>;
 const {rate,card}=selected;
 const calc=calculateCourier(rate,hours,days);
 if(!calc)return <p className={styles.notice}>Не удалось рассчитать выбранный тариф: проверьте продолжительность базовой смены.</p>;
 const components=[
 ["Ставка за час",rub(rate.rate_hour)],["Стоп SLA 15",rub(rate.rate_piece)],
 ["Стоп SLA 30 и более",extraValue(rate,"Оплата за стоп SLA 30 и более")??"—"],
 ["Доплата за вес",extraValue(rate,"Доплата за вес")??"—"],
 ["Порог веса, кг",extraValue(rate,"Порог веса (кг)")??"—"],
 ["Средняя надбавка за базовую смену",rub(rate.surcharge_per_shift)],
 ["Стопов в базовую смену",amount(rate.pieces_per_shift)],
 ["Фиксированная часть базовой смены",rub(rate.rate_shift)]
 ];
 const copy=()=>onCopy(["Самокат · "+rate.position,"Город: "+card.city,card.legal_entity?"Юр. лицо: "+card.legal_entity:"",hours+" ч/смена · "+days+" смен/неделю · 4 недели","За смену: "+rub(calc.daily),"За неделю: "+rub(calc.weekly),"За 4 недели: "+rub(calc.monthly),"Расчётный доход по ставкам портала с учётом средней надбавки; фактический доход зависит от заказов и условий."].filter(Boolean).join("\n"));
 return <div className={styles.workspace}>
 <section className={styles.panel}>
  <header className={styles.head}><div><span className={styles.kicker}>РАСЧЁТ ПО СТАВКАМ ПОРТАЛА</span><h3>Калькулятор дохода курьера</h3><p>{cities.length} городов · {rows.length} тарифов</p></div><Button size="sm" onClick={()=>void refreshRates()}>Обновить ставки</Button></header>
  <div className={styles.filters}>
   <label>Город<select value={currentCity} onChange={e=>{setCity(e.target.value);setEntity("");setRateId("");}}>{cities.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
   <label>Юридическое лицо<select value={currentEntity} onChange={e=>{setEntity(e.target.value);setRateId("");}}><option value="">Все юрлица</option>{entities.filter(Boolean).map(e=><option key={e}>{e}</option>)}</select></label>
   <label>Должность и ЦФЗ<select value={rate.id} onChange={e=>setRateId(e.target.value)}>{options.map(({rate:r,card:c})=><option key={r.id} value={r.id}>{r.position}{c.legal_entity?" · "+c.legal_entity:""}</option>)}</select></label>
   <label>Часов в смене<select value={hours} onChange={e=>setHours(Number(e.target.value))}>{range(16).map(n=><option key={n}>{n}</option>)}</select></label>
   <label>Смен в неделю<select value={days} onChange={e=>setDays(Number(e.target.value))}>{range(7).map(n=><option key={n}>{n}</option>)}</select></label>
   <div className={styles.hours}><span>Часов за 4 недели</span><strong>{calc.monthHours}</strong></div>
  </div>
  <div className={styles.results}>{[["За смену",calc.daily],["За неделю",calc.weekly],["За 4 недели",calc.monthly]].map(([label,n])=><div key={label} className={styles.metric}><span>{label}</span><strong>{rub(n as number)}</strong></div>)}</div>
  <div className={styles.head}><p>{card.city} · {rate.position}{card.legal_entity?" · "+card.legal_entity:""}</p><Button variant="primary" size="sm" onClick={()=>void copy()}>Копировать расчёт</Button></div>
  <p className={styles.note}>Модель оригинального калькулятора: совокупный доход базовой смены ÷ её длительность × выбранные часы, затем × смены в неделю × 4 недели. Средние надбавки масштабируются пропорционально времени; бонус за месяц (если задан) не входит в этот расчёт.</p>
 </section>
 <section className={styles.panel}>
  <header className={styles.head}><div><span className={styles.kicker}>СОСТАВ ТАРИФА</span><h3>Стандартные ставки и надбавки</h3></div><Button size="sm" onClick={()=>setShowStandard(v=>!v)}>{showStandard?"Скрыть":"Показать"}</Button></header>
  {showStandard&&<><div className={styles.details}>{components.map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
  <div className={styles.details}>{[["Доход без средней надбавки",calc.base],["Совокупный доход за "+rate.shift_hours+" ч",calc.standard],["Стандартная неделя",calc.standardWeek],["Стандартный месяц",calc.standardMonth]].map(([label,n])=><div key={label}><span>{label}</span><strong>{rub(n as number|null)}</strong></div>)}</div>
  <p className={styles.note}>Стандартные неделя и месяц используют график и число смен из тарифа портала. SLA 30 и доплата за вес показаны справочно: уже учтённые компоненты не прибавляются повторно. {calc.stopsPerHour!==null?"Расчётная нагрузка: "+amount(calc.stopsPerHour)+" стопа/час.":""}</p></>}
 </section>
 <section className={styles.panel}>
  <header className={styles.head}><div><span className={styles.kicker}>СРАВНЕНИЕ ВАРИАНТОВ</span><h3>Все доступные тарифы города</h3><p>{options.length} вариантов · {hours} ч × {days} смен в неделю</p></div></header>
  <div className={styles.tableWrap}><table><thead><tr><th>Должность / ЦФЗ</th><th>За час</th><th>За смену</th><th>За неделю</th><th>За 4 недели</th></tr></thead><tbody>{options.map(({rate:r,card:c})=>{const m=calculateCourier(r,hours,days);return <tr key={r.id} className={r.id===rate.id?styles.selected:""}><th scope="row"><button type="button" aria-pressed={r.id===rate.id} onClick={()=>setRateId(r.id)}>{r.position}<small>{c.legal_entity||"Юрлицо не указано"}</small></button></th><td>{rub(r.rate_hour)}</td><td>{rub(m?.daily??null)}</td><td>{rub(m?.weekly??null)}</td><td>{rub(m?.monthly??null)}</td></tr>})}</tbody></table></div>
  <p className={styles.note}>Отображаются только существующие тарифы, отсутствующие позиции не подменяются нулём. Данные не являются гарантией выплаты и не учитывают индивидуальные удержания.</p>
 </section>
 </div>;
}
