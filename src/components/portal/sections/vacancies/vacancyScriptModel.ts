import type {InterviewValues} from "../knowledge/scriptModel";
import type {CatalogMaterial} from "../knowledge/knowledgeCatalog";
import {incomePerShift,incomePerWeek,incomePerMonth,shiftsPerMonth,type RateWithCard} from "../rates/rateMetrics";
import type {RateSchedule} from "@/lib/supabase/rates.types";
import {projectRateKey} from "./vacancyRateKey";

export function scriptProjectKey(title:string){
 const key=title.trim().toLowerCase();
 // A generic collector card is not the courier or kitchen vacancy.
 return key==="сборщик_самокат_"?key:projectRateKey(title);
}
export function linkedScripts(rows:CatalogMaterial[],projectTitle:string){
 return rows.filter(r=>r.category==="scripts"&&!r.archived&&r.has_body&&!!r.project&&scriptProjectKey(r.project)===scriptProjectKey(projectTitle))
   .sort((a,b)=>a.title.localeCompare(b.title,"ru"));
}
/** Known role-specific scripts; never infer that a kitchen operator is a generic picker. */
export function scriptRateCompatible(script:Pick<CatalogMaterial,"id"|"project">,selected:RateWithCard){
 if(scriptProjectKey(script.project)!==scriptProjectKey(selected.card.project))return false;
 const position=selected.rate.position.toLowerCase();
 switch(script.id){
  case "1491ac2b-cb5a-4c22-b1a1-a0624bfca9c3":
  case "c864e84d-553a-4e56-9e92-02071e943f46":return /^вело[- ]?курьер(?:\s|\(|$)/u.test(position);
  case "25861ced-9f31-4d9a-a018-0bf8f4696f2c":return /оператор.*кухн|комплектовщик готовых блюд/u.test(position);
  case "9fbb5c12-3c47-4154-a3ae-2b188b050bb5":return /курьер/u.test(position);
  case "1f3544db-636c-4bba-86f4-bceffa7d23cf":return /оператор азс/u.test(position);
  case "472a8e7b-1a3f-4b84-b3af-9445b8c66d01":return /^(кассир|повар|уборщик)$/u.test(position);
  case "cab467ba-eeec-4230-bd81-f8601e0a363e":return /кладовщик/u.test(position);
  case "2e7d818e-d3a5-46cf-a531-5969168aceba":return /вело[- ]?курьер/u.test(position);
  case "8d7f8f13-9d7e-4d8b-9ce0-6eda56efac5e":return /сборщик|повар/u.test(position);
  case "6e55a6df-9f76-493d-ac28-8742e75cb896":return /бариста|менеджер/u.test(position);
  default:return true;
 }
}
const number=(n:number|null|undefined)=>n==null?"":String(Math.round(n*100)/100).replace(".",",");
export function tariffInterviewValues({rate,card}:RateWithCard):InterviewValues{
 const schedule=rate.schedule==="flexible"?"Гибкий":rate.schedule==="parttime"?"Частичная занятость":rate.schedule??"";
 return {city:card.city,position:rate.position,schedule,legalEntity:card.legal_entity,shiftHours:number(rate.shift_hours),hourRate:number(rate.rate_hour),
  shifts:number(rate.shifts_per_month??shiftsPerMonth(rate.schedule as RateSchedule|null)),monthly:number(incomePerMonth(rate)),weekIncome:number(incomePerWeek(rate)),shiftIncome:number(incomePerShift(rate)),
  average:rate.unit==="order"||rate.unit==="hour_order"?number(rate.rate_piece):"",payrollBanks:card.payroll_banks.join(", ")};
}
export function offerText(values:InterviewValues){
 const pairs:[keyof InterviewValues,string,string][]=[["city","Город",""],["position","Должность / вариант тарифа",""],["legalEntity","Юрлицо",""],["schedule","График по тарифу",""],["shiftHours","Часов в смене",""],["hourRate","За час"," ₽"],["shiftIncome","За смену"," ₽"],["weekIncome","За неделю"," ₽"],["monthly","За месяц"," ₽"],["shifts","Смен в месяц",""],["payrollBanks","Банки",""]];
 return pairs.filter(([key])=>values[key]?.trim()).map(([key,label,unit])=>label+": "+values[key]+unit).join("\n");
}
